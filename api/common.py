"""Helpers shared by the alert and report routes."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException

import db
from signing import verify

IST = timezone(timedelta(hours=5, minutes=30))
STALE_S = 120
CONTRACT = Path(__file__).resolve().parent.parent / "contract"
CONFIG = json.loads((CONTRACT / "config.json").read_text())
ZONES = json.loads((CONTRACT / "zones.geojson").read_text())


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


def check_signed(body: dict, sent_at: str):
    """Check what was actually sent, not the re-serialised model."""
    if not verify(body):
        raise HTTPException(401, "bad signature")
    if abs((datetime.now(IST) - parse_time(sent_at)).total_seconds()) > STALE_S:
        raise HTTPException(401, "stale timestamp")


def get_device(s, device_id: str, pubkey: str, simulated: bool = False) -> db.Device:
    device = s.get(db.Device, device_id)
    if device is None:
        device = db.Device(device_id=device_id, pubkey=pubkey, simulated=simulated)
        s.add(device)
        s.flush()
    elif device.pubkey != pubkey:
        raise HTTPException(401, "device key does not match")
    return device
