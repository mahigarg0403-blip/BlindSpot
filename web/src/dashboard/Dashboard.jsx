import { useState, useMemo } from "react";
import data from "./incidents.mock.json";
import MapView from "./MapView";
import IncidentPanel from "./IncidentPanel";
import "./dashboard.css";

const when = (ts) =>
  new Date(ts).toLocaleString("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

export default function Dashboard() {
  const [selected, setSelected] = useState(null);
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("newest");
  const [reviews, setReviews] = useState({});
  const [open, setOpen] = useState(true); // floating list
  const [focus, setFocus] = useState(0);  // for "Zoom to pin"
  const [query, setQuery] = useState(""); // search text

  const statusOf = (i) => reviews[i.incident_id] || i.status;

  const ofType = useMemo(
    () => data.filter((i) => type === "all" || i.type === type),
    [type]
  );

  const shown = ofType
    .filter((i) => status === "all" || statusOf(i) === status)
    .filter((i) =>
      (i.type.replace("_", " ") + " " + i.incident_id).includes(query.toLowerCase())
    )
    .sort((a, b) =>
      sort === "severity" ? b.severity - a.severity : new Date(b.ts) - new Date(a.ts)
    );

  return (
    <main className="layout">
      <header className="top">
        <button className="ghost" onClick={() => setOpen(!open)}>☰</button>
        <h1>BlindSpot <span>Inspector</span></h1>
        <div className="counts">
          <span><b>{data.length}</b> total</span>
          <span><b>{data.filter((i) => i.severity_band === "High").length}</b> high</span>
        </div>
      </header>

      <div className="body">
        {open && (
          <aside className="side">
            <input
              className="search"
              placeholder="Search type or ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />

            <div className="row">
              <select value={type} onChange={(e) => { setType(e.target.value); setSelected(null); }}>
                <option value="all">All types</option>
                <option value="construction">Construction</option>
                <option value="fireworks">Fireworks</option>
                <option value="loud_music">Loud music</option>
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="newest">Newest</option>
                <option value="severity">Severity</option>
              </select>
            </div>

            <div className="pills">
              {["all", "pending", "approved", "dismissed"].map((s) => (
                <button key={s} className={status === s ? "pill on" : "pill"} onClick={() => setStatus(s)}>
                  {s}
                </button>
              ))}
            </div>

            {shown.map((i) => (
              <button
                key={i.incident_id}
                className={`card ${i.type} ${selected?.incident_id === i.incident_id ? "active" : ""}`}
                onClick={() => setSelected(i)}
              >
                <small>{when(i.ts)} · {i.incident_id}</small>
                <b>{i.type.replace("_", " ")}</b>
                <div className="meta">
                  <span className={"badge " + i.severity_band}>{i.severity_band}</span>
                  <span>{statusOf(i)}</span>
                  {i.simulated && <span className="badge sim">Simulated</span>}
                </div>
              </button>
            ))}
            {shown.length === 0 && <p className="muted">No incidents match.</p>}
          </aside>
        )}

        <MapView
          incidents={ofType}
          selected={selected}
          focus={focus}
          drawer={Boolean(selected)}
          onSelect={setSelected}
        />

        {!selected && (
          <div className="summary">
            {["pending", "approved", "dismissed"].map((s) => (
              <div key={s}>
                <small>{s}</small>
                <b>{data.filter((i) => statusOf(i) === s).length}</b>
              </div>
            ))}
          </div>
        )}

        {selected && (
          <IncidentPanel
            incident={selected}
            time={when(selected.ts)}
            status={statusOf(selected)}
            onReview={(d) => setReviews({ ...reviews, [selected.incident_id]: d })}
            onZoom={() => setFocus(focus + 1)}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </main>
  );
}