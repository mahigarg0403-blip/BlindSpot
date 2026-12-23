"""Demo-only routes: zone, reset, simulated neighbours."""
import base64
import uuid
from datetime import datetime

from fastapi import APIRouter
from nacl.signing import SigningKey
from pydantic import BaseModel, Field
from sqlalchemy import delete

import db
from common import IST
from crypto_utils import canonical
from reports import accept_report

router = APIRouter(prefix="/api/v1/demo")
zone = {"zone_id": "residential"}


class Zone(BaseModel):
    zone_id: str


class Simulate(BaseModel):
    count: int = Field(ge=1, le=20)
    lat: float
    lon: float


@router.get("/zone")
def get_zone():
    return zone


@router.post("/zone")
def set_zone(z: Zone):
    zone["zone_id"] = z.zone_id
    return zone


@router.post("/reset")
def reset():
    with db.Session() as s:
        for table in (db.Clip, db.AuditLog, db.Alert, db.Report, db.Incident):
            s.execute(delete(table))
        s.commit()
    return {"ok": True}


def b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


@router.post("/simulate-reports")
def simulate(req: Simulate):
    from main import get_clock  # imported here to avoid a circular import

    counted, reasons = 0, set()
    for _ in range(req.count):
        key = SigningKey.generate()
        pub = b64(bytes(key.verify_key))
        body = {
            "report_id": str(uuid.uuid4()),
            "device_id": pub[:16],
            "device_pubkey": pub,
            "ts": get_clock()["iso"],
            "sent_at": datetime.now(IST).isoformat(timespec="seconds"),
            "lat": f"{req.lat:.6f}",
            "lon": f"{req.lon:.6f}",
            "type": "loud_music",
        }
        body["signature"] = b64(key.sign(canonical(body)).signature)
        with db.Session() as s:
            result = accept_report(s, body, simulated=True)
        if result["counted"]:
            counted += 1
        else:
            reasons.add(result["reason"])
    return {"counted": counted, "refused": sorted(reasons)}
