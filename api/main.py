"""Blind Spot cloud API: core routes."""
import json
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ValidationError
from sqlalchemy import select

CONTRACT = Path(__file__).resolve().parent.parent / "contract"
sys.path.append(str(CONTRACT))

import db  # noqa: E402
import models  # noqa: E402  (contract/models.py)
from signing import verify  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
STALE_S = 120

RULES = json.loads((CONTRACT / "rules.json").read_text())
ZONES = json.loads((CONTRACT / "zones.geojson").read_text())
CONFIG = json.loads((CONTRACT / "config.json").read_text())

db.Base.metadata.create_all(db.engine)
app = FastAPI(title="Blind Spot API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

clock_offset = timedelta(0)  # demo clock = real time + offset


def session():
    with db.Session() as s:
        yield s


def as_ist(t: datetime) -> datetime:
    # SQLite drops the timezone; everything is stored as IST
    return t.replace(tzinfo=IST) if t.tzinfo is None else t.astimezone(IST)


def parse_time(value: str) -> datetime:
    try:
        t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(422, f"bad timestamp: {value}")
    if t.tzinfo is None:
        raise HTTPException(422, "timestamp needs a timezone")
    return t.astimezone(IST)


def severity(duration_s: float, confidence: float, sources: float) -> float:
    return round(0.4 * min(duration_s / 60, 1) + 0.4 * confidence + 0.2 * min(sources / 3, 1), 2)


def band(score: float) -> str:
    return "Low" if score < 0.4 else "Medium" if score <= 0.7 else "High"


def incident_json(s, i: db.Incident) -> dict:
    alerts = s.scalars(select(db.Alert).where(db.Alert.incident_id == i.incident_id)).all()
    reports = s.scalars(select(db.Report).where(db.Report.incident_id == i.incident_id)).all()
    has_clip = s.scalar(select(db.Clip).where(db.Clip.incident_id == i.incident_id).limit(1)) is not None
    withheld = None
    if not has_clip:
        withheld = next((a.body["clip"]["withheld_reason"] for a in alerts if a.body["clip"]["withheld_reason"]), None)
    return {
        "incident_id": i.incident_id,
        "type": i.type,
        "rule_id": i.rule_id,
        "ts": as_ist(i.ts).isoformat(timespec="seconds"),
        "lat": i.lat,
        "lon": i.lon,
        "zone_id": i.zone_id,
        "confidence": i.confidence,
        "duration_s": i.duration_s,
        "severity": i.severity,
        "severity_band": band(i.severity),
        "device_count": len({a.device_id for a in alerts}),
        "report_count": len({r.device_id for r in reports}),
        "status": i.status,
        "clip": {"present": has_clip, "withheld_reason": withheld},
        "simulated": i.simulated,
    }


@app.get("/")
@app.get("/api/v1/health")
def health():
    return {"ok": True, "rules_version": RULES["version"]}


@app.get("/api/v1/rules")
def rules():
    return RULES


@app.get("/api/v1/zones")
def zones():
    return ZONES


class Clock(BaseModel):
    iso: str


@app.get("/api/v1/demo/clock")
def get_clock():
    return {"iso": (datetime.now(IST) + clock_offset).isoformat(timespec="seconds")}


@app.post("/api/v1/demo/clock")
def set_clock(clock: Clock):
    global clock_offset
    clock_offset = parse_time(clock.iso) - datetime.now(IST)
    return get_clock()


@app.post("/api/v1/alerts", status_code=201)
async def post_alert(request: Request, s=Depends(session)):
    try:
        body = await request.json()
        alert = models.Alert.model_validate(body)
    except (ValueError, ValidationError) as e:
        raise HTTPException(422, str(e))

    # verify what was actually sent, not the re-serialised model
    if not verify(body):
        raise HTTPException(401, "bad signature")
    if abs((datetime.now(IST) - parse_time(alert.ts)).total_seconds()) > STALE_S:
        raise HTTPException(401, "stale timestamp")

    clip = alert.clip
    if clip.present and not (clip.nonce and clip.ciphertext):
        raise HTTPException(422, "clip is marked present but has no data")
    if s.get(db.Alert, alert.alert_id):
        raise HTTPException(409, "alert already received")

    device = s.get(db.Device, alert.device_id)
    if device is None:
        device = db.Device(device_id=alert.device_id, pubkey=alert.device_pubkey)
        s.add(device)
        s.flush()
    elif device.pubkey != alert.device_pubkey:
        raise HTTPException(401, "device key does not match")

    event_ts = parse_time(alert.event_ts)
    confidence = float(alert.confidence)
    incident = db.Incident(
        incident_id="inc-" + uuid.uuid4().hex[:8],
        type="fireworks" if alert.sound_group == "fireworks" else "construction",
        rule_id=alert.rule_id,
        ts=event_ts,
        lat=float(alert.lat),
        lon=float(alert.lon),
        zone_id=alert.zone_id,
        confidence=confidence,
        duration_s=alert.duration_s,
        severity=severity(alert.duration_s, confidence, 1),
        simulated=device.simulated,
    )
    s.add(incident)
    s.flush()
    s.add(db.Alert(
        alert_id=alert.alert_id,
        device_id=alert.device_id,
        incident_id=incident.incident_id,
        event_ts=event_ts,
        body={**body, "clip": {**body["clip"], "ciphertext": None}},  # audio lives only in clips
    ))
    s.flush()
    if clip.present:
        s.add(db.Clip(
            alert_id=alert.alert_id,
            incident_id=incident.incident_id,
            nonce=clip.nonce,
            ciphertext=clip.ciphertext,
            expires_at=db.utcnow() + timedelta(days=CONFIG["server"]["clip_retention_days"]),
        ))
    s.commit()
    return {"incident_id": incident.incident_id}


@app.get("/api/v1/incidents")
def list_incidents(status: str | None = None, s=Depends(session)):
    query = select(db.Incident).order_by(db.Incident.ts.desc())
    if status:
        query = query.where(db.Incident.status == status)
    return [incident_json(s, i) for i in s.scalars(query)]


@app.get("/api/v1/incidents/{incident_id}")
def get_incident(incident_id: str, s=Depends(session)):
    incident = s.get(db.Incident, incident_id)
    if incident is None:
        raise HTTPException(404, "no such incident")
    return incident_json(s, incident)


@app.get("/api/v1/incidents/{incident_id}/clip")
def get_clip(incident_id: str, x_role: str = Header(default=""), s=Depends(session)):
    if x_role != "inspector":
        raise HTTPException(403, "inspector role required")
    clip = s.scalar(
        select(db.Clip)
        .where(db.Clip.incident_id == incident_id, db.Clip.expires_at > db.utcnow())
        .limit(1)
    )
    if clip is None:
        raise HTTPException(404, "no clip")
    s.add(db.AuditLog(incident_id=incident_id, role=x_role, action="clip_opened"))
    s.commit()
    alert = s.get(db.Alert, clip.alert_id)
    return {
        "incident_id": incident_id,
        "format": "wav",
        "nonce": clip.nonce,
        "ciphertext": clip.ciphertext,
        "duration_s": alert.body["clip"]["duration_s"],
    }
