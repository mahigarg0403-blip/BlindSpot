from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

Decimal6 = r"^-?\d{1,3}\.\d{6}$"   # lat, lon
Unit2 = r"^(0\.\d{2}|1\.00)$"      # confidence
Zone = Literal["residential", "silence", "commercial"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Clip(Strict):
    present: bool
    format: Optional[Literal["wav"]]
    nonce: Optional[str]
    ciphertext: Optional[str]
    duration_s: int = Field(ge=0, le=15)
    withheld_reason: Optional[Literal["voice_detected"]]


class Alert(Strict):
    alert_id: str
    device_id: str
    device_pubkey: str
    ts: str       # demo clock, used for the rules
    sent_at: str  # real time, used for the freshness check
    lat: str = Field(pattern=Decimal6)
    lon: str = Field(pattern=Decimal6)
    zone_id: Zone
    sound_group: Literal["construction", "heavy_engine", "fireworks"]
    confidence: str = Field(pattern=Unit2)
    duration_s: int = Field(ge=0)
    rule_id: Literal["R-NIGHT-CONSTRUCTION", "R-WINTER-CONSTRUCTION", "R-FIREWORKS"]
    rule_version: str
    verdict: Literal["ALERT"]
    clip: Clip
    signature: str


class Report(Strict):
    report_id: str
    device_id: str
    device_pubkey: str
    ts: str       # demo clock
    sent_at: str  # real time
    lat: str = Field(pattern=Decimal6)
    lon: str = Field(pattern=Decimal6)
    type: Literal["loud_music"]
    level_rel: Optional[str] = None  # leave out of the signed body if unused
    signature: str


class ReportResult(Strict):
    counted: bool
    reason: Optional[Literal["legal_hours", "duplicate"]] = None  # only when not counted
