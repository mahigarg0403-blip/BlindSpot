import base64
import json
import os
import tempfile
import uuid
from datetime import datetime

os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"

import jsonschema
import pytest
from fastapi.testclient import TestClient
from nacl.signing import SigningKey

import main
from signing import canonical

client = TestClient(main.app)
KEY = SigningKey.generate()
SCHEMA = json.loads((main.CONTRACT / "incident.schema.json").read_text())


@pytest.fixture(autouse=True)
def clean_incidents():
    client.post("/api/v1/demo/reset")


def b64(data):
    return base64.b64encode(data).decode()


def make_alert(voiced=False, **changes):
    body = {
        "alert_id": uuid.uuid4().hex,
        "device_id": "node-1",
        "device_pubkey": b64(bytes(KEY.verify_key)),
        "ts": "2026-11-17T23:04:00+05:30",
        "sent_at": datetime.now(main.IST).isoformat(),
        "lat": "28.666500",
        "lon": "77.232700",
        "zone_id": "residential",
        "sound_group": "construction",
        "confidence": "0.82",
        "duration_s": 15,
        "rule_id": "R-NIGHT-CONSTRUCTION",
        "rule_version": "2026.1",
        "verdict": "ALERT",
        "clip": {
            "present": not voiced,
            "format": None if voiced else "wav",
            "nonce": None if voiced else "bm9uY2U=",
            "ciphertext": None if voiced else "c2VjcmV0",
            "duration_s": 0 if voiced else 15,
            "withheld_reason": "voice_detected" if voiced else None,
        },
        **changes,
    }
    body["signature"] = b64(KEY.sign(canonical(body)).signature)
    return body


def test_static_routes_and_clock():
    assert client.get("/api/v1/rules").json()["version"] == "2026.1"
    assert len(client.get("/api/v1/zones").json()["features"]) == 3
    r = client.post("/api/v1/demo/clock", json={"iso": "2026-11-17T23:00:00+05:30"})
    assert r.json()["iso"].startswith("2026-11-17T23:00")


def test_alert_becomes_incident_and_clip_is_protected():
    r = client.post("/api/v1/alerts", json=make_alert())
    assert r.status_code == 201, r.text
    url = f"/api/v1/incidents/{r.json()['incident_id']}"
    incident = client.get(url).json()
    jsonschema.validate(incident, SCHEMA)
    assert incident["ts"] == "2026-11-17T23:04:00+05:30"
    assert incident["severity"] == 0.49
    assert incident in client.get("/api/v1/incidents?status=pending").json()
    assert client.get(url + "/clip").status_code == 403
    clip = client.get(url + "/clip", headers={"X-Role": "inspector"})
    assert clip.json()["ciphertext"] == "c2VjcmV0"


def test_voiced_alert_has_no_clip():
    r = client.post("/api/v1/alerts", json=make_alert(voiced=True))
    url = f"/api/v1/incidents/{r.json()['incident_id']}"
    assert client.get(url).json()["clip"] == {"present": False, "withheld_reason": "voice_detected"}
    assert client.get(url + "/clip", headers={"X-Role": "inspector"}).status_code == 404


def test_rejections():
    tampered = make_alert()
    tampered["confidence"] = "0.99"
    assert client.post("/api/v1/alerts", json=tampered).status_code == 401
    old = make_alert(sent_at="2026-01-01T00:00:00+05:30")
    assert client.post("/api/v1/alerts", json=old).status_code == 401
    good = make_alert()
    assert client.post("/api/v1/alerts", json=good).status_code == 201
    assert client.post("/api/v1/alerts", json=good).status_code == 409
    assert client.post("/api/v1/alerts", json={"x": 1}).status_code == 422


def test_health():
    assert client.get("/api/v1/health").json()["ok"] is True


def make_report(key, n, ts="2026-11-20T23:40:00+05:30"):
    body = {
        "report_id": uuid.uuid4().hex,
        "device_id": f"phone-{n}",
        "device_pubkey": b64(bytes(key.verify_key)),
        "ts": ts,
        "sent_at": datetime.now(main.IST).isoformat(),
        "lat": "28.668100",
        "lon": "77.235400",
        "type": "loud_music",
    }
    body["signature"] = b64(key.sign(canonical(body)).signature)
    return body


def send(body):
    return client.post("/api/v1/reports", json=body).json()


def music():
    return [i for i in client.get("/api/v1/incidents").json() if i["type"] == "loud_music"]


def test_ten_devices_make_exactly_one_incident():
    keys = [SigningKey.generate() for _ in range(11)]
    assert send(make_report(keys[0], 0, "2026-11-20T15:00:00+05:30")) == {
        "counted": False, "reason": "legal_hours"}
    for n in range(9):
        assert send(make_report(keys[n], n)) == {"counted": True}
    assert send(make_report(keys[0], 0)) == {"counted": False, "reason": "duplicate"}
    assert music() == []
    send(make_report(keys[9], 9))
    send(make_report(keys[10], 10))
    [incident] = music()
    jsonschema.validate(incident, SCHEMA)
    assert incident["report_count"] == 11
    assert incident["severity_band"] == "Medium"


def post_alert(**changes):
    r = client.post("/api/v1/alerts", json=make_alert(**changes))
    assert r.status_code == 201, r.text
    return r.json()["incident_id"]


def test_nearby_alerts_merge():
    first = post_alert()
    assert post_alert(device_id="node-2", ts="2026-11-17T23:08:00+05:30", confidence="0.90") == first
    incident = client.get(f"/api/v1/incidents/{first}").json()
    jsonschema.validate(incident, SCHEMA)
    assert incident["device_count"] == 2
    assert incident["duration_s"] == 30
    assert incident["confidence"] == 0.9
    assert incident["severity"] == 0.69


def test_far_late_or_different_alerts_stay_separate():
    ids = {
        post_alert(),
        post_alert(lat="28.670000"),
        post_alert(ts="2026-11-17T23:30:00+05:30"),
        post_alert(sound_group="fireworks", rule_id="R-FIREWORKS"),
    }
    assert len(ids) == 4


def test_review_routes_once_and_stats_count():
    a = post_alert()
    b = post_alert(sound_group="fireworks", rule_id="R-FIREWORKS")

    def decide(i, decision):
        return client.post(f"/api/v1/incidents/{i}/review",
                           json={"decision": decision, "reviewer": "test"})

    assert decide(a, "approve").json()["routing"] == ["DPCC", "MCD", "Resident group"]
    assert decide(a, "dismiss").status_code == 409
    assert decide(b, "dismiss").json()["routing"] == []
    assert decide("inc-none", "approve").status_code == 404
    assert decide(b, "maybe").status_code == 422
    jsonschema.validate(client.get(f"/api/v1/incidents/{a}").json(), SCHEMA)
    stats = client.get("/api/v1/stats").json()
    assert stats["total"] == 2
    assert stats["by_type"] == {"construction": 1, "fireworks": 1}
    assert stats["by_hour"] == {"23": 2}
    assert stats["by_status"] == {"approved": 1, "dismissed": 1}


def test_reviewed_incident_takes_no_new_reports():
    for n in range(10):
        send(make_report(SigningKey.generate(), f"a{n}"))
    [old] = music()
    client.post(f"/api/v1/incidents/{old['incident_id']}/review",
                json={"decision": "dismiss", "reviewer": "test"})
    assert send(make_report(SigningKey.generate(), "late")) == {"counted": True}
    [same] = music()
    assert same["report_count"] == 10


def rows(table):
    with main.db.Session() as s:
        return s.scalars(main.select(table)).all()


def test_opening_a_clip_writes_one_audit_row():
    url = f"/api/v1/incidents/{post_alert()}/clip"
    client.get(url)  # refused, so not logged
    client.get(url, headers={"X-Role": "inspector"})
    [row] = rows(main.db.AuditLog)
    assert (row.role, row.action) == ("inspector", "clip_opened")


def test_expired_clips_are_deleted():
    incident_id = post_alert()
    with main.db.Session() as s:
        clip = s.scalar(main.select(main.db.Clip))
        clip.expires_at = main.db.utcnow() - main.timedelta(seconds=1)
        s.commit()
    client.get("/api/v1/incidents")
    assert rows(main.db.Clip) == []
    url = f"/api/v1/incidents/{incident_id}/clip"
    assert client.get(url, headers={"X-Role": "inspector"}).status_code == 404
