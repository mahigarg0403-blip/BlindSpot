const rules = {
  "R-NIGHT-CONSTRUCTION": "No loud construction between 10 pm and 6 am.",
  "R-WINTER-CONSTRUCTION": "Construction is banned from 10 Dec to 20 Jan.",
  "R-FIREWORKS": "Fireworks are not allowed outside the permitted slots.",
  "R-MUSIC-NIGHT": "No loud music between 10 pm and 6 am.",
};

const routes = { construction: "DPCC and MCD", fireworks: "Police and DPCC", loud_music: "Police" };

export default function IncidentPanel({ incident: i, time, status, onReview, onZoom, onClose }) {
  return (
    <section className="drawer">
      <button className="ghost close" onClick={onClose}>✕</button>
      <small>{time} · {i.incident_id}</small>
      <h2>{i.type.replace("_", " ")}</h2>
      {i.simulated && <span className="badge sim">Simulated</span>}

      <h4>Rule broken</h4>
      <p>{rules[i.rule_id]}<br /><small>{i.rule_id}</small></p>

      <h4>Severity: {i.severity_band} ({i.severity})</h4>
      <div className="bar"><div style={{ width: i.severity * 100 + "%" }} /></div>

      <h4>Details</h4>
      <p>
        Confidence: {Math.round(i.confidence * 100)}%<br />
        {i.type === "loud_music" ? `Reports: ${i.report_count}` : `Devices: ${i.device_count}`}<br />
        Location: {Number(i.lat).toFixed(4)}, {Number(i.lon).toFixed(4)}<br />
        Zone: {i.zone_id}
      </p>

      <h4>Evidence</h4>
      <p className="muted">
        {i.clip.present
          ? "Audio clip available. Player comes with the live API."
          : i.clip.withheld_reason
          ? "Clip withheld: voice detected."
          : "No clip for this incident."}
      </p>

      <button className="ghost wide" onClick={onZoom}>Zoom to pin</button>

      {status === "pending" ? (
        <div className="row">
          <button className="approve" onClick={() => onReview("approved")}>Approve</button>
          <button className="dismiss" onClick={() => onReview("dismissed")}>Dismiss</button>
        </div>
      ) : (
        <p>Status: <b>{status}</b>{status === "approved" && ` · Routed to ${routes[i.type]}`}</p>
      )}
    </section>
  );
}