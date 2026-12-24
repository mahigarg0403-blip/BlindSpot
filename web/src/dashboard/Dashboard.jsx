import { useState, useEffect } from "react";
import { AreaChart, Area, XAxis, YAxis, Tooltip, PieChart, Pie, ResponsiveContainer } from "recharts";
import mock from "./incidents.mock.json";
import MapView from "./MapView";
import IncidentPanel from "./IncidentPanel";
import "./dashboard.css";
import { ResidentView, GovernmentView } from "./RoleViews";

const API = "https://blindspot-pc70.onrender.com/api/v1/incidents";
const labels = { connecting: "Connecting...", ok: "Connected", down: "Not responding" };
const colors = { construction: "#f2a900", fireworks: "#ff6f61", loud_music: "#009688" };
const pages = ["Overview", "Incidents", "Insights"];
const nice = (text) => String(text).replace("_", " ");

const when = (ts) =>
  new Date(ts).toLocaleString("en-IN", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

export default function Dashboard() {
  const [page, setPage] = useState(0);
  const [mapOpen, setMapOpen] = useState(false);
  const [mode, setMode] = useState("mock");
  const [live, setLive] = useState([]);
  const [server, setServer] = useState("connecting");
  const [selectedId, setSelectedId] = useState(null);
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [reviews, setReviews] = useState({});
  const [focus, setFocus] = useState(0);
  const [role, setRole] = useState("inspector"); // demo only, not real security

  // ask the server again 2 seconds after each reply
  useEffect(() => {
    // government view only needs counts, so it does not fetch incidents
    if (mode !== "live" || role === "government") return;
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
          last = text;
        }
        setServer("ok");
      } catch {
        if (!stopped) setServer("down");
      }
      if (!stopped) timer = setTimeout(poll, 2000);
    };

    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [mode, role]);

  const data = mode === "mock" ? mock : live;
  const statusOf = (i) => reviews[i.incident_id] || i.status;
  const selected = data.find((i) => i.incident_id === selectedId);
  const newest = [...data].sort((a, b) => new Date(b.ts) - new Date(a.ts));

  const shown = newest
    .filter((i) => type === "all" || i.type === type)
    .filter((i) => status === "all" || statusOf(i) === status)
    .filter((i) => (nice(i.type) + " " + i.incident_id).includes(query.toLowerCase()));

  const countBy = (key) =>
    data.reduce((acc, i) => ({ ...acc, [i[key]]: (acc[i[key]] || 0) + 1 }), {});

  const hourly = Array.from({ length: 24 }, (_, h) => ({
    hour: h + ":00",
    count: data.filter((i) => Number(i.ts.slice(11, 13)) === h).length,
  }));

  const byType = Object.entries(countBy("type")).map(([name, value]) => ({
    name: nice(name), value, fill: colors[name],
  }));

  const openIncident = (i) => {
    setSelectedId(i.incident_id);
    setPage(1);
    setMapOpen(false);
  };

  const turn = (step) => {
    setPage(page + step);
    setSelectedId(null);
  };

  const switchMode = (m) => {
    setMode(m);
    setLive([]);
    setSelectedId(null);
    setReviews({});
  };

  const card = (i) => (
    <button key={i.incident_id} className={"card " + i.type} onClick={() => openIncident(i)}>
      <small>{when(i.ts)} · {i.incident_id}</small>
      <b>{nice(i.type)}</b>
      <div className="meta">
        <span className={"badge " + i.severity_band}>{i.severity_band}</span>
        <span>{statusOf(i)}</span>
        {i.simulated && <span className="badge sim">Simulated</span>}
      </div>
    </button>
  );

  const roleSelect = (
    <select value={role} aria-label="View as" onChange={(e) => {
      setRole(e.target.value);
      setSelectedId(null);
      setMapOpen(false);
    }}>
      <option value="inspector">Inspector</option>
      <option value="resident">Resident group</option>
      <option value="government">Government</option>
    </select>
  );

  const modeSwitch = (
    <div className="switch">
      {["mock", "live"].map((m) => (
        <button key={m} className={mode === m ? "on" : ""} onClick={() => switchMode(m)}>
          {m}
        </button>
      ))}
    </div>
  );

  if (role !== "inspector") {
    return (
      <main className="layout roles">
        <div className="wrap">
          <header>
            <div>
              <h1>BlindSpot <span>{role === "resident" ? "Resident group" : "Government"}</span></h1>
              <div className="status">{mode === "mock" ? "Sample data" : "Live data"} · counts only</div>
            </div>
            <div className="actions">{roleSelect}{modeSwitch}</div>
          </header>
          {role === "resident" ? (
            <>
              {mode === "live" && server !== "ok" && <p className="muted">{labels[server]}</p>}
              <ResidentView data={data.map((i) => ({ ...i, status: statusOf(i) }))} />
            </>
          ) : (
            <GovernmentView data={data} live={mode === "live"} />
          )}
        </div>
      </main>
    );
  }

  return (
    <main className={mapOpen ? "layout" : "layout reading"}>
      <MapView
        incidents={data.filter((i) => type === "all" || i.type === type)}
        selected={selected}
        focus={focus}
        onSelect={openIncident}
      />

      {mapOpen ? (
        <button className="back" onClick={() => setMapOpen(false)}>← Back to booklet</button>
      ) : (
        <div className="shade">
          <section className="book">
            <header className="top">
              <div>
                <h1>BlindSpot <span>Inspector</span></h1>
                <div className={"status " + (mode === "mock" ? "" : server)}>
                  ● {mode === "mock" ? "Sample data" : labels[server]}
                </div>
              </div>
              <div className="actions">
                {roleSelect}
                {modeSwitch}
                <button className="ghost" onClick={() => setMapOpen(true)}>Open map</button>
              </div>
            </header>

            <div className="page">
              <h2>{pages[page]}</h2>

              {page === 0 && (
                <>
                  <div className="three">
                    {[
                      ["Pending", data.filter((i) => statusOf(i) === "pending").length],
                      ["Approved", data.filter((i) => statusOf(i) === "approved").length],
                      ["Total incidents", data.length],
                    ].map(([label, value]) => (
                      <div className="box" key={label}>
                        <small>{label}</small>
                        <strong>{value}</strong>
                      </div>
                    ))}
                  </div>

                  <div className="charts">
                    <div className="box">
                      <h3>Incidents by hour</h3>
                      <ResponsiveContainer width="100%" height={180}>
                        <AreaChart data={hourly}>
                          <XAxis dataKey="hour" stroke="#9ca3a0" fontSize={11} />
                          <YAxis allowDecimals={false} width={24} stroke="#9ca3a0" fontSize={11} />
                          <Tooltip contentStyle={{ background: "#222625", border: 0 }} />
                          <Area dataKey="count" stroke="#2dd4bf" fill="#2dd4bf33" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="box">
                      <h3>By type</h3>
                      <ResponsiveContainer width="100%" height={150}>
                        <PieChart>
                          <Pie data={byType} dataKey="value" innerRadius={45} outerRadius={70} stroke="none" />
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="key">
                        {byType.map((t) => (
                          <span key={t.name}><i style={{ background: t.fill }} />{t.name}</span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <h3>Recent incidents</h3>
                  <div className="three">{newest.slice(0, 3).map(card)}</div>
                </>
              )}

              {page === 1 && selected && (
                <IncidentPanel
                  incident={selected}
                  time={when(selected.ts)}
                  status={statusOf(selected)}
                  onReview={(d) => setReviews({ ...reviews, [selected.incident_id]: d })}
                  onZoom={() => { setFocus(focus + 1); setMapOpen(true); }}
                  onClose={() => setSelectedId(null)}
                />
              )}

              {page === 1 && !selected && (
                <>
                  <div className="row">
                    <input placeholder="Search type or ID" value={query}
                      onChange={(e) => setQuery(e.target.value)} />
                    <select value={type} onChange={(e) => setType(e.target.value)}>
                      <option value="all">All types</option>
                      <option value="construction">Construction</option>
                      <option value="fireworks">Fireworks</option>
                      <option value="loud_music">Loud music</option>
                    </select>
                    <select value={status} onChange={(e) => setStatus(e.target.value)}>
                      <option value="all">All statuses</option>
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="dismissed">Dismissed</option>
                    </select>
                  </div>
                  <div className="two">{shown.map(card)}</div>
                  {shown.length === 0 && <p className="muted">No incidents to show.</p>}
                </>
              )}

              {page === 2 && (
                <div className="charts">
                  {[["By type", countBy("type")], ["By zone", countBy("zone_id")]].map(([title, counts]) => (
                    <div className="box" key={title}>
                      <h3>{title}</h3>
                      {Object.entries(counts).map(([name, n]) => (
                        <div key={name}>
                          <p className="line"><span>{nice(name)}</span><b>{n}</b></p>
                          <div className="bar"><div style={{ width: (n / data.length) * 100 + "%" }} /></div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <footer className="nav">
              <button className="ghost" disabled={page === 0} onClick={() => turn(-1)}>‹ Back</button>
              <span>{page + 1} of {pages.length}</span>
              <button className="ghost" disabled={page === pages.length - 1} onClick={() => turn(1)}>Next ›</button>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
