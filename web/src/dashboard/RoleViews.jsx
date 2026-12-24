// Limited views: counts only. No map, clips, exact locations or Approve/Dismiss.
import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import "./roles.css";

const STATS = "https://blindspot-pc70.onrender.com/api/v1/stats";
const colors = { construction: "#f2a900", fireworks: "#ff6f61", loud_music: "#009688" };
const nice = (text) => String(text).replace("_", " ");
const hourOf = (i) => Number(i.ts.slice(11, 13));

const bands = [
  ["Morning (6 am to 12 pm)", (h) => h >= 6 && h < 12],
  ["Afternoon (12 to 6 pm)", (h) => h >= 12 && h < 18],
  ["Evening (6 to 10 pm)", (h) => h >= 18 && h < 22],
  ["Night (10 pm to 6 am)", (h) => h >= 22 || h < 6],
];

const count = (list, keyOf) =>
  list.reduce((acc, i) => ({ ...acc, [keyOf(i)]: (acc[keyOf(i)] || 0) + 1 }), {});

// number that counts up smoothly when it changes
function CountUp({ to }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    let frame;
    const start = performance.now();
    const begin = from.current;
    const step = (now) => {
      const p = Math.min(Math.max((now - start) / 800, 0), 1);
      const value = Math.round(begin + (to - begin) * (1 - (1 - p) ** 3));
      from.current = value;
      setShown(value);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);

  return <strong>{shown}</strong>;
}

function Total({ label, value, delay }) {
  return (
    <div className="box pop" style={{ animationDelay: delay + "ms" }}>
      <small>{label}</small>
      <CountUp to={value} />
    </div>
  );
}

// a card with one bar per row
function Bars({ title, rows, delay }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="box pop" style={{ animationDelay: delay + "ms" }}>
      <h3>{title}</h3>
      {rows.length === 0 && <p className="muted">Nothing yet.</p>}
      {rows.map(([name, n, color]) => (
        <div key={name}>
          <p className="line"><span>{nice(name)}</span><b>{n}</b></p>
          <div className="bar">
            <div className="grow" style={{ width: (n / max) * 100 + "%", background: color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const typeRows = (counts) => Object.entries(counts).map(([name, n]) => [name, n, colors[name]]);

// sample areas, not real ward boundaries
const areas = {
  "Kashmere Gate": [28.6665, 77.232],
  "Civil Lines": [28.677, 77.225],
  "Chandni Chowk": [28.656, 77.23],
  "Daryaganj": [28.644, 77.242],
};

// the closest sample area, or nothing if it is more than about 2 km away
function areaOf(i) {
  const far = ([lat, lon]) =>
    Math.hypot((i.lat - lat) * 111, (i.lon - lon) * 98); // roughly km in Delhi
  const [name, point] = Object.entries(areas).sort((a, b) => far(a[1]) - far(b[1]))[0];
  return far(point) <= 2 ? name : null;
}

// saved only in this browser, nothing is sent anywhere
const KEY = "blindspot-resident";
function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved && areas[saved.area] ? saved : null;
  } catch {
    return null;
  }
}

export function ResidentView({ data }) {
  const [profile, setProfile] = useState(loadProfile);
  const [open, setOpen] = useState(false);

  const save = (next) => {
    setProfile(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // storage blocked: the choice just lasts until refresh
    }
  };

  // first visit: pick an area
  if (!profile) {
    return (
      <div className="box pop picker">
        <h2>Select your area</h2>
        <p className="muted">No login needed. This stays on your device.</p>
        <div className="areas">
          {Object.keys(areas).map((name, n) => (
            <button key={name} className="pop" style={{ animationDelay: 150 + n * 90 + "ms" }}
              onClick={() => save({ name: "", area: name })}>
              {name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const near = data.filter((i) => areaOf(i) === profile.area);

  return (
    <>
      <div className="toprow">
        <div className="profile">
          <button aria-expanded={open} onClick={() => setOpen(!open)}>
            👤 {profile.name || "Resident"} · {profile.area} ▾
          </button>
          {open && (
            <div className="box pop menu">
              <label>
                Nickname (optional)
                <input value={profile.name} maxLength={20}
                  onChange={(e) => save({ ...profile, name: e.target.value })} />
              </label>
              <label>
                Your area
                <select value={profile.area}
                  onChange={(e) => save({ ...profile, area: e.target.value })}>
                  {Object.keys(areas).map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <button onClick={() => setOpen(false)}>Done</button>
            </div>
          )}
        </div>
        <Link className="reportlink" to="/report">📢 Report loud music</Link>
      </div>
      <Counts data={near} />
    </>
  );
}

function Counts({ data }) {
  const status = count(data, (i) => i.status);
  const simulated = data.filter((i) => i.simulated).length;

  return (
    <>
      <div className="three">
        <Total label="Incidents" value={data.length} delay={0} />
        <Total label="Waiting for review" value={status.pending || 0} delay={90} />
        <Total label="Approved" value={status.approved || 0} delay={180} />
      </div>
      <div className="tiles">
        <Bars title="By type" delay={270} rows={typeRows(count(data, (i) => i.type))} />
        <Bars title="By time of day" delay={360}
          rows={bands.map(([name, fits]) => [name, data.filter((i) => fits(hourOf(i))).length])} />
        <Bars title="By status" delay={450} rows={Object.entries(status)} />
      </div>
      {simulated > 0 && <p className="muted">Includes {simulated} simulated incident(s).</p>}
    </>
  );
}

// Live mode asks the server for counts only, never the incident list
export function GovernmentView({ data, live }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!live) return;
    let stopped = false;
    let timer;
    const poll = async () => {
      try {
        const res = await fetch(STATS);
        if (!res.ok) throw new Error("server said " + res.status);
        const json = await res.json();
        if (stopped) return;
        setStats(json);
        setError("");
      } catch (err) {
        if (!stopped) setError("Could not get stats: " + err.message);
      }
      if (!stopped) timer = setTimeout(poll, 2000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [live]);

  const s = live ? stats : {
    total: data.length,
    by_type: count(data, (i) => i.type),
    by_zone: count(data, (i) => i.zone_id),
    by_hour: count(data, hourOf),
  };

  if (!s) return <p className="muted">{error || "Connecting... this can take a minute."}</p>;

  const hours = Object.entries(s.by_hour)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([h, n]) => [h + ":00", n]);

  return (
    <>
      {error && live && <p className="muted">{error}</p>}
      <div className="three">
        <Total label="Total incidents" value={s.total} delay={0} />
        <Total label="Zones with incidents" value={Object.keys(s.by_zone).length} delay={90} />
        <Total label="Sound types" value={Object.keys(s.by_type).length} delay={180} />
      </div>
      <div className="tiles">
        <Bars title="By type" delay={270} rows={typeRows(s.by_type)} />
        <Bars title="By zone" delay={360} rows={Object.entries(s.by_zone)} />
        <Bars title="By hour" delay={450} rows={hours} />
      </div>
    </>
  );
}
