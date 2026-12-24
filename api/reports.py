"""Report intake: night rule, one report per device, 10 devices make an incident."""
import math
import uuid
from datetime import timedelta

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

import db
import models
from common import CONFIG, ZONES, as_ist, check_signed, get_device, parse_time, severity

SERVER = CONFIG["server"]


def metres(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371000 * math.asin(math.sqrt(a))


def zone_of(lat, lon) -> str:
    for f in ZONES["features"]:  # the demo zones are rectangles
        xs, ys = zip(*f["geometry"]["coordinates"][0])
        if min(xs) <= lon <= max(xs) and min(ys) <= lat <= max(ys):
            return f["properties"]["zone_id"]
    return "residential"


def accept_report(s, body: dict, simulated: bool = False) -> dict:
    try:
        report = models.Report.model_validate(body)
    except ValidationError as e:
        raise HTTPException(422, str(e))
    check_signed(body, report.sent_at)
    ts = parse_time(report.ts)
    if 6 <= ts.hour < 22:
        return {"counted": False, "reason": "legal_hours"}

    device = get_device(s, report.device_id, report.device_pubkey, simulated)
    window = timedelta(minutes=SERVER["report_window_min"])
    repeat = s.scalar(select(db.Report).where(
        db.Report.device_id == device.device_id,
        db.Report.event_ts > ts - window,
        db.Report.event_ts < ts + window).limit(1))
    if repeat or s.get(db.Report, report.report_id):
        return {"counted": False, "reason": "duplicate"}

    lat, lon = float(report.lat), float(report.lon)
    row = db.Report(report_id=report.report_id, device_id=device.device_id,
                    event_ts=ts, lat=lat, lon=lon)
    s.add(row)
    s.flush()
    group(s, row, ts, window)
    s.commit()
    return {"counted": True}


def group(s, row, ts, window):
    radius = SERVER["report_radius_m"]
    recent = s.scalars(select(db.Report).where(
        db.Report.event_ts >= ts - window, db.Report.event_ts <= ts)).all()

    # join an incident that is already running nearby
    ids = {r.incident_id for r in recent if r.incident_id}
    incident = next((i for i in (s.get(db.Incident, x) for x in ids)
                     if i.status == "pending" and metres(i.lat, i.lon, row.lat, row.lon) <= radius), None)
    if incident:
        row.incident_id = incident.incident_id
        s.flush()
        members = s.scalars(select(db.Report).where(
            db.Report.incident_id == incident.incident_id)).all()
    else:
        members = [r for r in recent
                   if not r.incident_id and metres(r.lat, r.lon, row.lat, row.lon) <= radius]
        if len({r.device_id for r in members}) < SERVER["report_threshold"]:
            return
        lat = sum(r.lat for r in members) / len(members)
        lon = sum(r.lon for r in members) / len(members)
        incident = db.Incident(
            incident_id="inc-" + uuid.uuid4().hex[:8], type="loud_music",
            rule_id="R-MUSIC-NIGHT", ts=min(as_ist(r.event_ts) for r in members),
            lat=round(lat, 6), lon=round(lon, 6), zone_id=zone_of(lat, lon),
            confidence=1.0, duration_s=0, severity=0, simulated=False)
        s.add(incident)
        s.flush()
        for r in members:
            r.incident_id = incident.incident_id

    count = len({r.device_id for r in members})
    times = [as_ist(r.event_ts) for r in members]
    incident.duration_s = int((max(times) - min(times)).total_seconds())
    incident.confidence = round(min(count / SERVER["report_threshold"], 1), 2)
    incident.severity = severity(incident.duration_s, incident.confidence, count / 4)
    incident.simulated = incident.simulated or any(
        s.get(db.Device, r.device_id).simulated for r in members)
