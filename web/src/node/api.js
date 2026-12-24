// Talks to the cloud. With no VITE_API_URL it runs in MOCK mode (nothing leaves the device).
import { encryptClip, signAlert } from '../shared/crypto.js';
import { encodeWav } from './wav.js';

export const API = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '');
const CLIP_KEY = import.meta.env?.VITE_CLIP_KEY || '';

export async function getJson(path) {
  const res = await fetch(`${API}/api/v1${path}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json();
}

export async function buildAlert(incident, { key, deviceId, time, zoneId, zone, config, ruleVersion, clipKey }) {
  const clip = { present: false, format: 'wav', nonce: null, ciphertext: null,
                 duration_s: 0, withheld_reason: null };
  if (incident.windows.length === 0) {
    clip.withheld_reason = 'voice_detected';
  } else if (!clipKey) {
    clip.withheld_reason = 'no_clip_key';
  } else {
    const wav = encodeWav(incident.windows, config.sample_rate);
    Object.assign(clip, await encryptClip(wav, clipKey),
      { present: true, duration_s: incident.windows.length * config.window_s });
    wav.fill(0);
  }
  incident.windows.forEach((w) => w.fill(0)); // plain audio is gone from here on

  // signAlert (D's module) adds device_pubkey and signature. Clip goes in BEFORE signing.
  return signAlert({
    alert_id: crypto.randomUUID(),
    device_id: deviceId,
    ts: new Date(time).toISOString(),   // demo clock
    sent_at: new Date().toISOString(),  // real time
    lat: Number(zone.lat).toFixed(6),
    lon: Number(zone.lon).toFixed(6),
    zone_id: zoneId,
    sound_group: incident.group,
    confidence: incident.confidence.toFixed(2), // string, so JS and Python sign the same bytes
    duration_s: incident.count * config.window_s,
    rule_id: incident.ruleId,
    rule_version: ruleVersion,
    verdict: 'ALERT',
    clip,
  }, key);
}

export async function sendAlert(incident, context) {
  const alert = await buildAlert(incident, { ...context, clipKey: CLIP_KEY });
  if (!API) { console.log('MOCK send', alert); return { alert, mock: true }; }
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(`${API}/api/v1/alerts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(alert),
      });
    } catch (error) { // network problem: try again
      if (attempt === 3) throw error;
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Server said ${res.status}: ${await res.text()}`);
    return { alert, mock: false };
  }
}
