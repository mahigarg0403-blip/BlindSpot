"""The eight demo scenes against a running API. WIPES incidents and reports.

From api/:  python scene_tests.py https://blindspot-pc70.onrender.com
"""
import base64
import json
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from nacl.signing import SigningKey

from signing import canonical

IST = timezone(timedelta(hours=5, minutes=30))
CONTRACT = Path(__file__).resolve().parent.parent / "contract"
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
api = httpx.Client(base_url=BASE + "/api/v1", timeout=90)
failed = []


def check(name, ok, got=""):
    print("PASS" if ok else "FAIL", name, "" if ok else got)
    if not ok:
        failed.append(name)


def verdict(rules, sound, time, zone):
    """Reads the rulebook the same way its 'evaluation' note says."""
    t = datetime.fromisoformat(time)
    day, md, hm = t.strftime("%Y-%m-%d"), t.strftime("%m-%d"), t.strftime("%H:%M")
    for r in rules["rules"]:
        if sound not in r["sounds"] or zone in r.get("exclude_zones", []):
            continue
        if "dates" in r and day not in r["dates"]:
            continue
        if "season" in r:
            a, b = r["season"]
            if not (a <= md <= b if a <= b else md >= a or md <= b):
                continue
        if "times" in r and not any(
                a <= hm < b if a < b else hm >= a or hm < b for a, b in r["times"]):
            continue
        return r["verdict"], r["id"]
    return "ALLOWED", None


def signed(key, **fields):
    pub = base64.b64encode(bytes(key.verify_key)).decode()
    body = {"device_id": "scene-" + pub[:12], "device_pubkey": pub,
            "sent_at": datetime.now(IST).isoformat(timespec="seconds"),
            "lat": "28.666500", "lon": "77.232700", **fields}
    body["signature"] = base64.b64encode(key.sign(canonical(body)).signature).decode()
    return body


def alert(sound, rule, ts, voiced=False):
    clip = {"present": not voiced, "format": None if voiced else "wav",
            "nonce": None if voiced else "bm9uY2U=",
            "ciphertext": None if voiced else "c2VjcmV0",
            "duration_s": 0 if voiced else 15,
            "withheld_reason": "voice_detected" if voiced else None}
    r = api.post("/alerts", json=signed(
        SigningKey.generate(), alert_id=uuid.uuid4().hex, ts=ts, zone_id="residential",
        sound_group=sound, confidence="0.82", duration_s=15, rule_id=rule,
        rule_version="2026.1", verdict="ALERT", clip=clip))
    if r.status_code != 201:
        check(f"alert accepted ({rule})", False, r.text)
        return None
    return api.get("/incidents/" + r.json()["incident_id"]).json()


def report(key, ts):
    return api.post("/reports", json=signed(
        key, report_id=uuid.uuid4().hex, ts=ts, type="loud_music")).json()


def reset():
    api.post("/demo/reset").raise_for_status()


rules = api.get("/rules").json()
vectors = json.loads((CONTRACT / "rules_test_vectors.json").read_text())
bad = [v["id"] for v in vectors if verdict(rules, v["sound"], v["time"], v["zone"])
       != (v["expected_verdict"], v["expected_rule_id"])]
check(f"live rulebook passes {len(vectors)} test vectors", not bad, bad)

for name, sound, time, zone, want in [
    ("1 Tue 3pm drilling ignored", "construction", "2026-10-06T15:00", "residential", "ALLOWED"),
    ("5 Diwali slot allowed", "fireworks", "2026-11-07T21:00", "residential", "ALLOWED"),
    ("5 silence zone alerts", "fireworks", "2026-11-07T21:00", "silence", "ALERT"),
]:
    check(name, verdict(rules, sound, time + ":00+05:30", zone)[0] == want)

for name, sound, rule, ts in [
    ("2 night drilling", "construction", "R-NIGHT-CONSTRUCTION", "2026-10-06T23:00:00+05:30"),
    ("3 winter ban", "construction", "R-WINTER-CONSTRUCTION", "2026-12-15T15:00:00+05:30"),
    ("4 fireworks", "fireworks", "R-FIREWORKS", "2026-10-06T23:00:00+05:30"),
]:
    reset()
    i = alert(sound, rule, ts)
    if i:
        check(name, i["rule_id"] == rule and i["type"] == sound and i["clip"]["present"], i)

reset()
i = alert("construction", "R-NIGHT-CONSTRUCTION", "2026-10-06T23:00:00+05:30", voiced=True)
if i:
    check("6 voiced alert is note only", i["clip"] == {
        "present": False, "withheld_reason": "voice_detected"}, i["clip"])

reset()
r = report(SigningKey.generate(), "2026-10-06T15:00:00+05:30")
check("7 report at 3pm refused", r == {"counted": False, "reason": "legal_hours"}, r)
api.post("/demo/clock", json={"iso": "2026-10-06T23:00:00+05:30",
                              "zone_id": "residential"}).raise_for_status()
for _ in range(5):
    report(SigningKey.generate(), "2026-10-06T23:00:00+05:30")
check("7 no incident at 5 reports", api.get("/incidents").json() == [])
r = api.post("/demo/simulate-reports",
             json={"count": 5, "lat": 28.6665, "lon": 77.2327}).json()
music = api.get("/incidents").json()
check("7 ten reports make one incident",
      len(music) == 1 and music[0]["report_count"] == 10 and music[0]["simulated"], (r, music))

reset()
i = alert("construction", "R-NIGHT-CONSTRUCTION", "2026-10-06T23:00:00+05:30")
if i:
    url = "/incidents/" + i["incident_id"]
    check("8 clip hidden without role", api.get(url + "/clip").status_code == 403)
    c = api.get(url + "/clip", headers={"X-Role": "inspector"})
    check("8 inspector gets clip", c.status_code == 200, c.text)
    r = api.post(url + "/review", json={"decision": "approve", "reviewer": "scene-test"}).json()
    check("8 approve routes", r.get("routing") == ["DPCC", "MCD", "Resident group"], r)
    s = api.get("/stats").json()
    check("8 stats update", s["by_status"] == {"approved": 1}, s)

reset()
print(f"\n{len(failed)} failed" if failed else "\nall scenes passed")
sys.exit(1 if failed else 0)
