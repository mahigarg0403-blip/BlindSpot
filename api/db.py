"""The six tables from contract/tables.sql, as SQLAlchemy models."""
import os
from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, ForeignKey, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

URL = os.getenv("DATABASE_URL", "sqlite:///blindspot.db")
# hosts give postgres:// or postgresql://; requirements.txt installs psycopg 3
for prefix in ("postgres://", "postgresql://"):
    if URL.startswith(prefix):
        URL = "postgresql+psycopg://" + URL[len(prefix):]

engine = create_engine(
    URL,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if URL.startswith("sqlite") else {},
)
Session = sessionmaker(engine)
TS = DateTime(timezone=True)


def utcnow():
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Device(Base):
    __tablename__ = "devices"
    device_id: Mapped[str] = mapped_column(primary_key=True)
    pubkey: Mapped[str]
    simulated: Mapped[bool] = mapped_column(default=False)
    first_seen: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Incident(Base):
    __tablename__ = "incidents"
    incident_id: Mapped[str] = mapped_column(primary_key=True)
    type: Mapped[str]
    rule_id: Mapped[str]
    ts: Mapped[datetime] = mapped_column(TS)
    lat: Mapped[float]
    lon: Mapped[float]
    zone_id: Mapped[str]
    confidence: Mapped[float]
    duration_s: Mapped[int]
    severity: Mapped[float]
    status: Mapped[str] = mapped_column(default="pending")
    simulated: Mapped[bool] = mapped_column(default=False)


class Alert(Base):
    __tablename__ = "alerts"
    alert_id: Mapped[str] = mapped_column(primary_key=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.device_id"))
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.incident_id"))
    event_ts: Mapped[datetime] = mapped_column(TS)
    body: Mapped[dict] = mapped_column(JSON)


class Report(Base):
    __tablename__ = "reports"
    report_id: Mapped[str] = mapped_column(primary_key=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.device_id"))
    incident_id: Mapped[str | None] = mapped_column(ForeignKey("incidents.incident_id"))
    event_ts: Mapped[datetime] = mapped_column(TS)
    lat: Mapped[float]
    lon: Mapped[float]


class Clip(Base):
    __tablename__ = "clips"
    alert_id: Mapped[str] = mapped_column(ForeignKey("alerts.alert_id"), primary_key=True)
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.incident_id"))
    nonce: Mapped[str]
    ciphertext: Mapped[str]
    expires_at: Mapped[datetime] = mapped_column(TS)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    incident_id: Mapped[str]
    role: Mapped[str]
    action: Mapped[str]
    at: Mapped[datetime] = mapped_column(TS, default=utcnow)
