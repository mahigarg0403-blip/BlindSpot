CREATE TABLE devices (
  device_id TEXT PRIMARY KEY,
  pubkey TEXT NOT NULL,
  simulated BOOLEAN NOT NULL DEFAULT FALSE,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE incidents (
  incident_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  ts TIMESTAMPTZ NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  zone_id TEXT NOT NULL,
  confidence REAL NOT NULL,
  duration_s INTEGER NOT NULL,
  severity REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  simulated BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE alerts (
  alert_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices,
  incident_id TEXT REFERENCES incidents,
  event_ts TIMESTAMPTZ NOT NULL,
  body JSONB NOT NULL
);
CREATE TABLE reports (
  report_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices,
  incident_id TEXT REFERENCES incidents,
  event_ts TIMESTAMPTZ NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL
);
CREATE TABLE clips (
  alert_id TEXT PRIMARY KEY REFERENCES alerts,
  incident_id TEXT NOT NULL REFERENCES incidents,
  nonce TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE audit_log (
  id SERIAL PRIMARY KEY,
  incident_id TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
