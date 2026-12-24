// Limited views: counts only. No map, clips, exact locations or Approve/Dismiss.
import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import "./roles.css";

const INCIDENTS = "https://blindspot-pc70.onrender.com/api/v1/incidents";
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
function Bars({ title, rows, delay, onPick }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="box pop" style={{ animationDelay: delay + "ms" }}>
      <h3>{title}</h3>
      {rows.length === 0 && <p className="muted">Nothing yet.</p>}
      {rows.map(([name, n, color]) => {
        const Row = onPick ? "button" : "div";
        return (
          <Row key={name} className={onPick ? "pick" : undefined}
            onClick={onPick ? () => onPick(name) : undefined}>
            <span className="line"><span>{nice(name)}{onPick ? " ›" : ""}</span><b>{n}</b></span>
            <span className="bar">
              <span className="grow" style={{ width: (n / max) * 100 + "%", background: color }} />
            </span>
          </Row>
        );
      })}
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

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = (h) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
// area and hour only: no exact location or minute
const when = (i) => `${Number(i.ts.slice(8, 10))} ${months[i.ts.slice(5, 7) - 1]}, around ${clock(hourOf(i))}`;
const placeOf = (i) => areaOf(i) || "Other area";

export function GovernmentView({ data, live }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null); // "all", a sound type, or nothing

  useEffect(() => {
    if (!live) return;
    let stopped = false;
    let timer;
    const poll = async () => {
      try {
        const res = await fetch(INCIDENTS);
        if (!res.ok) throw new Error("server said " + res.status);
        const json = await res.json();
        if (stopped) return;
        setList(json);
        setError("");
      } catch (err) {
        if (!stopped) setError("Could not get data: " + err.message);
      }
      if (!stopped) timer = setTimeout(poll, 2000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [live]);

  const all = live ? list : data;
  if (!all) return <p className="muted">{error || "Connecting... this can take a minute."}</p>;

  if (picked) {
    const shown = picked === "all" ? all : all.filter((i) => i.type === picked);
    const newest = [...shown].sort((a, b) => b.ts.localeCompare(a.ts));
    return (
      <div key={picked}>
        <button className="back-cards" onClick={() => setPicked(null)}>← Back</button>
        <h2>{picked === "all" ? "Where incidents happened" : nice(picked)}</h2>
        {picked === "all" && (
          <Bars title="By area" delay={0}
            rows={Object.entries(count(shown, placeOf)).sort((a, b) => b[1] - a[1])} />
        )}
        {newest.length === 0 && <p className="muted">Nothing yet.</p>}
        <div className="tiles">
          {newest.map((i, n) => (
            <div className="box pop" key={i.incident_id} style={{ animationDelay: n * 80 + "ms" }}>
              <h3 style={{ color: colors[i.type] }}>{nice(i.type)}</h3>
              <p>{when(i)}</p>
              <p className="muted">{placeOf(i)} · {i.zone_id}{i.simulated ? " · simulated" : ""}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const byHour = count(all, hourOf);
  const top = Math.max(0, ...Object.values(byHour));
  const peaks = Object.keys(byHour).filter((h) => byHour[h] === top).map(Number);
  const hours = Object.entries(byHour)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([h, n]) => [clock(Number(h)), n]);

  return (
    <>
      {error && live && <p className="muted">{error}</p>}
      <div className="three">
        <button className="box pop" onClick={() => setPicked("all")}>
          <small>Total incidents · see where ›</small>
          <CountUp to={all.length} />
        </button>
        <Total label="Zones with incidents" value={Object.keys(count(all, (i) => i.zone_id)).length} delay={90} />
        <div className="box pop" style={{ animationDelay: "180ms" }}>
          <small>Peak hour{peaks.length > 1 ? "s" : ""}</small>
          <strong>{peaks.length ? peaks.map(clock).join(", ") : "–"}</strong>
        </div>
      </div>
      <div className="tiles">
        <Bars title="By type · tap for details" delay={270}
          rows={typeRows(count(all, (i) => i.type))} onPick={setPicked} />
        <Bars title="By zone" delay={360} rows={Object.entries(count(all, (i) => i.zone_id))} />
        <Bars title="By hour" delay={450} rows={hours} />
      </div>
    </>
  );
}
