import { useState, useEffect } from "react";
import { decryptClip } from "../shared/crypto";
import mock from "./incidents.mock.json";

const API = "https://blindspot-pc70.onrender.com/api/v1/incidents";

const rules = {
  "R-NIGHT-CONSTRUCTION": "No loud construction between 10 pm and 6 am.",
  "R-WINTER-CONSTRUCTION": "Construction is banned from 10 Dec to 20 Jan.",
  "R-FIREWORKS": "Fireworks are not allowed outside the permitted slots.",
  "R-MUSIC-NIGHT": "No loud music between 10 pm and 6 am.",
};

// same list as the server, used if the page was refreshed after approving
const routes = {
  construction: ["DPCC", "MCD", "Resident group"],
  fireworks: ["Police", "DPCC", "Resident group"],
  loud_music: ["Police", "Resident group"],
};

// fetches, unscrambles and plays one clip
function ClipPlayer({ id }) {
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");

  // free the audio from memory when the player closes
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const load = async () => {
    setNote("Loading...");
    try {
      const key = import.meta.env.VITE_CLIP_KEY;
      if (!key) throw new Error("clip key missing in .env");

      const res = await fetch(`${API}/${id}/clip`, { headers: { "X-Role": "inspector" } });
      if (!res.ok) throw new Error("server said " + res.status);

      const clip = await res.json();
      const bytes = await decryptClip(clip, key);
      const mime = clip.format?.includes("/") ? clip.format : "audio/" + (clip.format || "wav");
      setUrl(URL.createObjectURL(new Blob([bytes], { type: mime })));
      setNote("");
    } catch (err) {
      console.error(err);
      setNote("Could not load clip: " + (err.message || "wrong key or damaged file"));
    }
  };

  return (
    <>
      {url ? (
        <audio controls src={url} style={{ width: "100%" }} />
      ) : (
        <button className="ghost wide" onClick={load}>Play clip</button>
      )}
      {note && <p className="muted">{note}</p>}
    </>
  );
}

// Approve / Dismiss. Real incidents are saved on the server, sample ones only on screen.
function Review({ incident: i, sample, status, onReview }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [sentTo, setSentTo] = useState(null);

  const send = async (decision, newStatus) => {
    if (sample) return onReview(newStatus);
    setBusy(true);
    setNote("Saving...");
    try {
      const res = await fetch(`${API}/${i.incident_id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reviewer: "inspector" }),
      });
      if (res.status === 409) throw new Error("someone already reviewed this one");
      if (!res.ok) throw new Error("server said " + res.status);

      const result = await res.json();
      setSentTo(result.routing);
      onReview(result.status);
      setNote("");
    } catch (err) {
      console.error(err);
      setNote("Not saved: " + err.message);
    }
    setBusy(false);
  };

  return (
    <>
      {status === "pending" ? (
        <div className="row">
          <button className="approve" disabled={busy} onClick={() => send("approve", "approved")}>Approve</button>
          <button className="dismiss" disabled={busy} onClick={() => send("dismiss", "dismissed")}>Dismiss</button>
        </div>
      ) : (
        <p>
          Status: <b>{status}</b>
          {status === "approved" && ` · Routed to ${(sentTo || routes[i.type]).join(", ")}`}
        </p>
      )}
      {note && <p className="muted">{note}</p>}
    </>
  );
}

export default function IncidentPanel({ incident: i, time, status, onReview, onZoom, onClose }) {
  const sample = mock.includes(i); // true for the made-up incidents

  return (
    <div className="detail">
      <button className="ghost" onClick={onClose}>← Back to list</button>
      <h2>{i.type.replace("_", " ")}</h2>
      <small>{time} · {i.incident_id}</small>
      {i.simulated && <p><span className="badge sim">Simulated</span></p>}

      <h4>Rule broken</h4>
      <p>{rules[i.rule_id] || i.rule_id}<br /><small>{i.rule_id}</small></p>

      <h4>Severity: {i.severity_band} ({Number(i.severity).toFixed(2)})</h4>
      <div className="bar"><div style={{ width: Number(i.severity) * 100 + "%" }} /></div>

      <h4>Details</h4>
      <p>
        Confidence: {Math.round(Number(i.confidence) * 100)}%<br />
        {i.type === "loud_music" ? `Reports: ${i.report_count}` : `Devices: ${i.device_count}`}<br />
        Location: {Number(i.lat).toFixed(4)}, {Number(i.lon).toFixed(4)}<br />
        Zone: {i.zone_id}
      </p>

      <h4>Evidence</h4>
      {i.clip?.present && !sample ? (
        <ClipPlayer key={i.incident_id} id={i.incident_id} />
      ) : (
        <p className="muted">
          {i.clip?.present
            ? "Sample incident. Switch to Live to play real audio."
            : i.clip?.withheld_reason
            ? "Clip withheld: voice detected."
            : "No clip for this incident."}
        </p>
      )}

      <button className="ghost wide" onClick={onZoom}>Zoom to pin</button>

      <Review key={i.incident_id} incident={i} sample={sample} status={status} onReview={onReview} />
    </div>
  );
}
