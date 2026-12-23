import IncidentPanel from "./IncidentPanel";
import { useState, useMemo } from "react";
import data from "./incidents.mock.json";
import MapView from "./MapView";
import "./dashboard.css";

export default function Dashboard() {
  const [selected, setSelected] = useState(null); // clicked incident
  const [type, setType] = useState("all");        // chosen filter
  const [reviews, setReviews] = useState({}); // your approve/dismiss choices

  // filter, then sort newest first
  const incidents = useMemo(
    () =>
      data
        .filter((i) => type === "all" || i.type === type)
        .sort((a, b) => new Date(b.ts) - new Date(a.ts)),
    [type]
  );
  {selected && (
  <IncidentPanel
    incident={selected}
    status={reviews[selected.incident_id] || selected.status}
    onReview={(d) => setReviews({ ...reviews, [selected.incident_id]: d })}
    onClose={() => setSelected(null)}
  />
)}

  return (
    <main className="layout">
      <aside className="list">
        <h1>BlindSpot: Inspector</h1>

        <select
          className="filter"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setSelected(null);
          }}
        >
          <option value="all">All types</option>
          <option value="construction">Construction</option>
          <option value="fireworks">Fireworks</option>
          <option value="loud_music">Loud music</option>
        </select>

        {incidents.map((i) => (
          <button
            key={i.incident_id}
            className={selected?.incident_id === i.incident_id ? "card active" : "card"}
            onClick={() => setSelected(i)}
          >
            <b>{i.type.replace("_", " ")}</b>
            <span>{reviews[i.incident_id] || i.status}</span>
            <span className={"badge " + i.severity_band}>{i.severity_band}</span>
            {i.simulated && <span className="badge sim">Simulated</span>}
          </button>
        ))}
      </aside>
      <MapView incidents={incidents} selected={selected} onSelect={setSelected} />
    </main>
  );
}