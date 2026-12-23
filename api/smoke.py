"""Post one alert and 10 reports: python smoke.py https://your-api-url"""
import base64
import sys
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from nacl.signing import SigningKey

from signing import canonical

API = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/") + "/api/v1"


def b64(data):
    return base64.b64encode(data).decode()


def post(path, **fields):
    key = SigningKey.generate()
    body = {
        "device_id": "smoke-" + uuid.uuid4().hex[:8],
        "device_pubkey": b64(bytes(key.verify_key)),
        "sent_at": datetime.now(timezone(timedelta(hours=5, minutes=30))).isoformat(),
        "ts": "2026-11-17T23:04:00+05:30",
        "lat": "28.666500",
        "lon": "77.232700",
        **fields,
    }
    body["signature"] = b64(key.sign(canonical(body)).signature)
    r = httpx.post(API + path, json=body, timeout=60)
    print(path, r.status_code, r.text)


post("/alerts", alert_id=uuid.uuid4().hex, zone_id="residential", sound_group="construction",
     confidence="0.82", duration_s=15, rule_id="R-NIGHT-CONSTRUCTION", rule_version="2026.1",
     verdict="ALERT", clip={"present": False, "format": None, "nonce": None, "ciphertext": None,
                            "duration_s": 0, "withheld_reason": "voice_detected"})
for _ in range(10):
    post("/reports", report_id=uuid.uuid4().hex, type="loud_music")
