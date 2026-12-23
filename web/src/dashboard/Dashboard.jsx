import { useState, useEffect, useMemo } from "react";
import mock from "./incidents.mock.json";
import MapView from "./MapView";
import IncidentPanel from "./IncidentPanel";
import "./dashboard.css";

const API = "https://blindspot-pc70.onrender.com/api/v1/incidents";
const labels = { connecting: "Connecting...", ok: "Connected", down: "Not responding" };

const when = (ts) =>
  new Date(ts).toLocaleString("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

export default function Dashboard() {
  const [mode, setMode] = useState("mock");
  const [live, setLive] = useState([]);
  const [server, setServer] = useState("connecting");
  const [selectedId, setSelectedId] = useState(null);
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("newest");
  const [query, setQuery] = useState("");
  const [reviews, setReviews] = useState({});
  const [focus, setFocus] = useState(0);

  // ask the server again 2 seconds after each reply
  useEffect(() => {
    if (mode !== "live") return;
    let stopped = false;
    let timer;
    let last = "";
    setServer("connecting");

    const poll = async () => {
      try {
        const res = await fetch(API);
        if (!res.ok) throw new Error(res.status);
        const text = await res.text();
        if (stopped) return;
        if (text !== last) {
          setLive(JSON.parse(text));
          last = text; // only redraw when something changes
        }
        setServer("ok");
      } catch {
        if (!stopped) setServer("down");
      }
      if (!stopped) timer = setTimeout(poll, 2000);
    };

    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [mode]);

  const data = mode === "mock" ? mock : live;
  const statusOf = (i) => reviews[i.incident_id] || i.status;
  const selected = data.find((i) => i.incident_id === selectedId);

  const ofType = useMemo(
    () => data.filter((i) => type === "all" || i.type === type),
    [data, type]
  );

  const shown = ofType
    .filter((i) => status === "all" || statusOf(i) === status)
    .filter((i) =>
      (i.type.replace("_", " ") + " " + i.incident_id).toLowerCase().includes(query.toLowerCase())
    )
    .sort((a, b) =>
      sort === "severity" ? b.severity - a.severity : new Date(b.ts) - new Date(a.ts)
    );

  const switchMode = (m) => {
    setMode(m);
    setLive([]);
    setSelectedId(null);
    setReviews({});
  };

  return (
    <main className="layout">
      <section className="left">
        <header className="top">
          <h1>BlindSpot <span>Inspector</span></h1>
          <div className="switch">
            {["mock", "live"].map((m) => (
              <button key={m} className={mode === m ? "on" : ""} onClick={() => switchMode(m)}>
                {m}
              </button>
            ))}
          </div>
        </header>

        <div className={"status " + (mode === "mock" ? "" : server)}>
          ● {mode === "mock" ? "Sample data" : labels[server]} · {data.length} total
        </div>

        {selected ? (
          <IncidentPanel
            incident={selected}
            time={when(selected.ts)}
            status={statusOf(selected)}
            onReview={(d) => setReviews({ ...reviews, [selected.incident_id]: d })}
            onZoom={() => setFocus(focus + 1)}
            onClose={() => setSelectedId(null)}
          />
        ) : (
          <>
            <input className="search" placeholder="Search type or ID"
              value={query} onChange={(e) => setQuery(e.target.value)} />

            <div className="row">
              <select value={type} onChange={(e) => setType(e.target.value)}>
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

            <div className="list">
              {shown.map((i) => (
                <button key={i.incident_id} className={"card " + i.type}
                  onClick={() => setSelectedId(i.incident_id)}>
                  <small>{when(i.ts)} · {i.incident_id}</small>
                  <b>{i.type.replace("_", " ")}</b>
                  <div className="meta">
                    <span className={"badge " + i.severity_band}>{i.severity_band}</span>
                    <span>{statusOf(i)}</span>
                    {i.simulated && <span className="badge sim">Simulated</span>}
                  </div>
                </button>
              ))}
              {shown.length === 0 && <p className="muted">No incidents to show.</p>}
            </div>

            <div className="summary">
              {["pending", "approved", "dismissed"].map((s) => (
                <div key={s}>
                  <small>{s}</small>
                  <b>{data.filter((i) => statusOf(i) === s).length}</b>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <MapView incidents={ofType} selected={selected} focus={focus}
        onSelect={(i) => setSelectedId(i.incident_id)} />
    </main>
  );
}