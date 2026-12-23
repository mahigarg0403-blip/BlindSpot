const rules = {
  "R-NIGHT-CONSTRUCTION": "No loud construction between 10 pm and 6 am.",
  "R-WINTER-CONSTRUCTION": "Construction is banned from 10 Dec to 20 Jan.",
  "R-FIREWORKS": "Fireworks are not allowed outside the permitted slots.",
  "R-MUSIC-NIGHT": "No loud music between 10 pm and 6 am.",
};

const routes = {
  construction: "DPCC and MCD",
  fireworks: "Police and DPCC",
  loud_music: "Police",
};

export default function IncidentPanel({ incident, status, onReview, onClose }) {
  const i = incident;
  return (
    <section className="panel">
      <button onClick={onClose}>Close</button>
      <h2>{i.type.replace("_", " ")}</h2>
      <p><b>{i.rule_id}</b><br />{rules[i.rule_id]}</p>

      <p>Severity: {i.severity} ({i.severity_band})</p>
      <progress value={i.severity} max="1" />

      <p>
        {i.type === "loud_music"
          ? i.report_count + " reports"
          : i.device_count + " device(s)"}
      </p>

      {i.clip.present && <audio controls src="/sample.wav" />}
      {i.clip.withheld_reason && <p>Clip withheld: voice detected.</p>}

      <p>Status: {status}</p>
      {status === "pending" && (
        <>
          <button onClick={() => onReview("approved")}>Approve</button>{" "}
          <button onClick={() => onReview("dismissed")}>Dismiss</button>
        </>
      )}
      {status === "approved" && <p>Routed to: {routes[i.type]}</p>}
    </section>
  );
}