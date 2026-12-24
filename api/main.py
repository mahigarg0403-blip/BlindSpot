"""Blind Spot cloud API: core routes."""
import json
import os
import sys
import uuid
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal


from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ValidationError
from sqlalchemy import delete, select

CONTRACT = Path(__file__).resolve().parent.parent / "contract"
sys.path.append(str(CONTRACT))

import db  # noqa: E402
import models  # noqa: E402  (contract/models.py)
from common import (CONFIG, IST, ZONES, as_ist, check_signed, get_device,  # noqa: E402
                    parse_time, severity)

from reports import accept_report, metres  # noqa: E402
from demo import router as demo_router  # noqa: E402

RULES = json.loads((CONTRACT / "rules.json").read_text())

db.Base.metadata.create_all(db.engine)
app = FastAPI(title="Blind Spot API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

clock_offset = timedelta(0)  # demo clock = real time + offset
demo_zone_id = "residential"  # zone picked in the demo panel
app.include_router(demo_router)

def session():
    with db.Session() as s:
        yield s


def purge_expired(s):
    """Delete clips past their expiry date, not just hide them."""
    s.execute(delete(db.Clip).where(db.Clip.expires_at <= db.utcnow()))
    s.commit()


with db.Session() as startup:
    purge_expired(startup)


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
    zone_id: str | None = None  # left out = keep the current zone


@app.get("/api/v1/demo/clock")
def get_clock():
    return {
        "iso": (datetime.now(IST) + clock_offset).isoformat(timespec="seconds"),
        "zone_id": demo_zone_id,
    }


@app.post("/api/v1/demo/clock")
def set_clock(clock: Clock):
    global clock_offset, demo_zone_id
    clock_offset = parse_time(clock.iso) - datetime.now(IST)
    if clock.zone_id:
        demo_zone_id = clock.zone_id
    return get_clock()


def find_open_incident(s, kind: str, ts: datetime, lat: float, lon: float):
    """A pending incident of this type, close enough in space and time."""
    window = timedelta(minutes=CONFIG["server"]["merge_window_min"])
    query = select(db.Incident).where(db.Incident.type == kind, db.Incident.status == "pending")
    for i in s.scalars(query.order_by(db.Incident.ts.desc())):
        if metres(i.lat, i.lon, lat, lon) > CONFIG["server"]["merge_radius_m"]:
            continue
        alerts = s.scalars(select(db.Alert).where(db.Alert.incident_id == i.incident_id))
        if any(abs(as_ist(a.event_ts) - ts) <= window for a in alerts):
            return i
    return None


def rescore(s, i: db.Incident):
    """Recalculate a device incident from all of its alerts."""
    alerts = s.scalars(select(db.Alert).where(db.Alert.incident_id == i.incident_id)).all()
    spans = sorted((as_ist(a.event_ts), as_ist(a.event_ts) + timedelta(seconds=a.body["duration_s"]))
                   for a in alerts)
    total, end = timedelta(0), spans[0][0]
    for start, stop in spans:  # overlapping time counts once
        total += max(stop - max(start, end), timedelta(0))
        end = max(end, stop)
    i.ts = spans[0][0]
    i.duration_s = int(total.total_seconds())
    i.confidence = max(float(a.body["confidence"]) for a in alerts)
    i.severity = severity(i.duration_s, i.confidence, len({a.device_id for a in alerts}))


@app.post("/api/v1/alerts", status_code=201)
async def post_alert(request: Request, s=Depends(session)):
    try:
        body = await request.json()
        alert = models.Alert.model_validate(body)
    except (ValueError, ValidationError) as e:
        raise HTTPException(422, str(e))

    check_signed(body, alert.sent_at)
    purge_expired(s)

    clip = alert.clip
    if clip.present and not (clip.nonce and clip.ciphertext):
        raise HTTPException(422, "clip is marked present but has no data")
    if s.get(db.Alert, alert.alert_id):
        raise HTTPException(409, "alert already received")

    device = get_device(s, alert.device_id, alert.device_pubkey)

    event_ts = parse_time(alert.ts)
    kind = "fireworks" if alert.sound_group == "fireworks" else "construction"
    lat, lon = float(alert.lat), float(alert.lon)
    incident = find_open_incident(s, kind, event_ts, lat, lon)
    if incident is None:
        incident = db.Incident(
            incident_id="inc-" + uuid.uuid4().hex[:8], type=kind, rule_id=alert.rule_id,
            ts=event_ts, lat=lat, lon=lon, zone_id=alert.zone_id,
            confidence=float(alert.confidence), duration_s=alert.duration_s,
            severity=0, simulated=device.simulated)
        s.add(incident)
        s.flush()
    incident.simulated = incident.simulated or device.simulated
    s.add(db.Alert(
        alert_id=alert.alert_id,
        device_id=alert.device_id,
        incident_id=incident.incident_id,
        event_ts=event_ts,
        body={**body, "clip": {**body["clip"], "ciphertext": None}},  # audio lives only in clips
    ))
    s.flush()
    rescore(s, incident)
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


@app.post("/api/v1/reports")
async def post_report(request: Request, s=Depends(session)):
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(422, "body is not JSON")
    return accept_report(s, body)


@app.get("/api/v1/incidents")
def list_incidents(status: str | None = None, s=Depends(session)):
    purge_expired(s)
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
    purge_expired(s)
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


ROUTES = {
    "construction": ["DPCC", "MCD"],
    "fireworks": ["Police", "DPCC"],
    "loud_music": ["Police"],
}
STATUS = {"approve": "approved", "dismiss": "dismissed"}


class Review(BaseModel):
    decision: Literal["approve", "dismiss"]
    reviewer: str


@app.post("/api/v1/incidents/{incident_id}/review")
def review(incident_id: str, r: Review, s=Depends(session)):
    incident = s.get(db.Incident, incident_id)
    if incident is None:
        raise HTTPException(404, "no such incident")
    if incident.status != "pending":
        raise HTTPException(409, "already reviewed")
    incident.status = STATUS[r.decision]
    s.add(db.AuditLog(incident_id=incident_id, role=r.reviewer, action=incident.status))
    s.commit()
    return {
        "incident_id": incident_id,
        "status": incident.status,
        # nothing is actually sent in the prototype
        "routing": ROUTES[incident.type] + ["Resident group"] if r.decision == "approve" else [],
    }


@app.get("/api/v1/stats")
def stats(s=Depends(session)):
    """Counts only: no devices, locations or audio."""
    incidents = s.scalars(select(db.Incident)).all()
    return {
        "total": len(incidents),
        "by_type": Counter(i.type for i in incidents),
        "by_hour": Counter(str(as_ist(i.ts).hour) for i in incidents),
        "by_zone": Counter(i.zone_id for i in incidents),
        "by_status": Counter(i.status for i in incidents),
    }
