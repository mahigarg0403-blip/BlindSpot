import { useEffect, useRef, useState } from 'react';
import config from '../../../contract/config.json';
import localRules from '../../../contract/rules.json';
import { activeClasses, evaluateRules } from './rules.js';
import { decide, groupScores } from './detect.js';
import { predictHead } from './head.js';
import { loadYamnet } from './model.js';
import { startMic } from './capture.js';
import { startFile } from './fileMode.js';
import { createIncidentBuilder } from './incident.js';
import { API, getJson, sendAlert } from './api.js';
import { generateDeviceKey } from '../shared/crypto.js';
import './node.css';
import { runBatchTest } from './batchTest.js';
const PRESETS = {
  'Tue 6 Oct, 3 pm': '2026-10-06T15:00:00+05:30',
  'Tue 6 Oct, 11 pm': '2026-10-06T23:00:00+05:30',
  '15 Dec, 3 pm': '2026-12-15T15:00:00+05:30',
  '7 Nov, 9 pm': '2026-11-07T21:00:00+05:30',
  '7 Nov, 10:30 pm': '2026-11-07T22:30:00+05:30',
};
const NICE = { construction: 'construction', heavy_engine: 'heavy engine', fireworks: 'fireworks' };

// A stable name for this node, kept on the device.
function getDeviceId() {
  let id = null;
  try { id = localStorage.getItem('blindspot-node-id'); } catch { /* private mode */ }
  id ||= `node-${crypto.randomUUID().slice(0, 12)}`;
  try { localStorage.setItem('blindspot-node-id', id); } catch { /* ignore */ }
  return id;
}

export default function NodePage() {
  const [ready, setReady] = useState('Loading model…');
  const [running, setRunning] = useState(false);
  const [source, setSource] = useState(API ? 'server' : 'manual');
  const [manualTime, setManualTime] = useState(PRESETS['Tue 6 Oct, 11 pm']);
  const [manualZone, setManualZone] = useState('residential');
  const [server, setServer] = useState(null); // { time, zoneId }
  const [rulebook, setRulebook] = useState(localRules);
  const [file, setFile] = useState(null);
  const [run, setRun] = useState(0); // bump to restart the input
  const [held, setHeld] = useState(0);
  const [meter, setMeter] = useState({ clips: 0, gated: 0 });
  const [scores, setScores] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const yamnet = useRef(null);
  const audio = useRef(null);
  const queue = useRef(Promise.resolve());
  const latest = useRef({});
  const builder = useRef(null);
  const device = useRef(null);
  device.current ??= { key: generateDeviceKey(), deviceId: getDeviceId() };

  const useServer = source === 'server' && server;
  const time = useServer ? server.time : manualTime;
  const zoneId = (useServer && server.zoneId) || manualZone;
  const zone = config.zones[zoneId] || config.zones.residential;
  const active = activeClasses(rulebook, time, zone.type);
  const listening = running && active.length > 0;
  latest.current = { time, zone, zoneId, rulebook };

  // Creates the incident builder once. It reads fresh values through latest.current.
  builder.current ??= createIncidentBuilder(config, async (incident) => {
    try {
      const { time, zone, zoneId, rulebook } = latest.current;
      const { alert, mock } = await sendAlert(incident,
        { ...device.current, time, zone, zoneId, config, ruleVersion: rulebook.version });
      const seconds = ((Date.now() - incident.startedAt) / 1000).toFixed(1);
      if (alert.clip.present) setMeter((m) => ({ ...m, clips: m.clips + 1 }));
      const note = alert.clip.present ? 'with clip' : `note only (${alert.clip.withheld_reason})`;
      setMessage(`${mock ? 'MOCK alert' : 'Alert sent'}: ${NICE[incident.group]}, ${incident.ruleId}, ${note}, ${seconds} s`);
      console.log('time-to-alert', seconds);
    } catch (e) {
      setError(`Send failed: ${e.message}`);
    }
  });

  useEffect(() => {
    loadYamnet(config)
      .then((y) => { yamnet.current = y; setReady(`Model ready (${y.backend})`); })
      .catch((e) => setError(`Model failed to load: ${e.message}`));
    if (API) getJson('/rules').then(setRulebook).catch((e) => setError(`Using built-in rules: ${e.message}`));
  }, []);

  // Read the demo clock and zone once a second.
  useEffect(() => {
    if (!API || source !== 'server') return undefined;
    let base = null;
    let busy = false; // do not pile up requests if the server is slow
    const id = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const [clock, z] = await Promise.all([getJson('/demo/clock'), getJson('/demo/zone')]);
        if (!base || base.iso !== clock.iso) base = { iso: clock.iso, at: Date.now() };
        const now = new Date(new Date(base.iso).getTime() + Date.now() - base.at);
        const zoneName = typeof z === 'string' ? z : z.zone_id || z.zone || z.id;
        if (!config.zones[zoneName]) throw new Error(`unknown zone ${JSON.stringify(z)}`);
        setServer({ time: now.toISOString(), zoneId: zoneName });
        setError((e) => (e.startsWith('Clock') ? '' : e));
      } catch (e) { setError(`Clock/zone: ${e.message}`); }
      busy = false;
    }, 1000);
    return () => clearInterval(id);
  }, [source]);

  async function handleWindow(samples, endedAt, startedAt = endedAt - config.window_s * 1000) {
    const { time, zone, rulebook } = latest.current;
    const activeNow = activeClasses(rulebook, time, zone.type);
    if (activeNow.length === 0) { samples.fill(0); return; }
    const t0 = performance.now();
    const { frames } = await yamnet.current.classify(samples);
    const ranked = yamnet.current.classNames
  .map((name, i) => ({
    name,
    score: Math.max(...frames.map((row) => row[i])),
  }))
  .sort((a, b) => b.score - a.score)
  .slice(0, 15);

console.table(ranked);

console.log('Audio diagnostics:', {
  length: samples.length,
  peak: Math.max(...samples.map((v) => Math.abs(v))),
  rms: Math.sqrt(
    samples.reduce((sum, v) => sum + v * v, 0) / samples.length
  ),
});
    const s = groupScores(frames, yamnet.current.groups, config.frame_threshold);
    const result = decide(s, activeNow, config);
    setScores({ ...s, ms: Math.round(performance.now() - t0), result });
    if (result.voiced) setMeter((m) => ({ ...m, gated: m.gated + 1 }));
    const ruleId = result.group && evaluateRules(rulebook, result.group, time, zone.type).ruleId;
    await builder.current.add(result, samples, ruleId, startedAt);
  }

  // One window at a time, in order.
  const onWindow = (...args) => {
    queue.current = queue.current.then(() => handleWindow(...args)).catch((e) => setError(e.message));
    return queue.current;
  };
  async function handleFileWindow(samples) {
  if (!yamnet.current) return;

  const t0 = performance.now();

  const { frames, embeddings, classNames } =
    await yamnet.current.classify(samples);

  // Original YAMNet rule-based result.
  const s = groupScores(
    frames,
    yamnet.current.groups,
    config.frame_threshold
  );

  const testClasses = Object.keys(config.labels);
  const ruleResult = decide(s, testClasses, config);

  // E's trained classifier result.
  const headResult = predictHead(
    frames,
    embeddings,
    classNames,
    yamnet.current.head
  );

  console.log('YAMNet rule result:', ruleResult);
  console.log('Trained head result:', headResult);

  setScores({
    ...s,
    ms: Math.round(performance.now() - t0),
    result: ruleResult,
    headResult,
  });

  if (ruleResult.voiced) {
    setMeter(m => ({ ...m, gated: m.gated + 1 }));
  }

  // File testing never creates or sends alerts.
  samples.fill(0);
}

const onFileWindow = (...args) => {
  queue.current = queue.current
    .then(() => handleFileWindow(...args))
    .catch((e) => setError(`File detection: ${e.message}`));

  return queue.current;
};

  // Microphone mode: only listen while a sound is banned.
useEffect(() => {
  if (!listening || file) return undefined;

  let stop = null;
  let cancelled = false;

  startMic(audio.current, config.window_s, onWindow, setHeld)
    .then((fn) => {
      if (cancelled) fn();
      else stop = fn;
    })
    .catch((e) => setError(`Audio: ${e.message}`));

  return () => {
    cancelled = true;
    stop?.();
  };
}, [listening, file, run]);

// File mode: test the detector independently of the demo clock.
useEffect(() => {
  if (!file || !yamnet.current) return undefined;

  let stop = null;
  let cancelled = false;

  async function playTest() {
    audio.current ??= new (window.AudioContext || window.webkitAudioContext)();
    await audio.current.resume();

    const fn = await startFile(
      audio.current,
      file,
      config.window_s,
      onFileWindow,
      setHeld,
      () => {
        setFile(null);
        setHeld(0);
      }
    );

    if (cancelled) fn();
    else stop = fn;
  }

  playTest().catch((e) => setError(`File test: ${e.message}`));

  return () => {
    cancelled = true;
    stop?.();
  };
}, [file]);

  useEffect(() => { if (!listening) { builder.current.discard(); setHeld(0); } }, [listening]);

  async function start() {
    setError('');
    audio.current ??= new (window.AudioContext || window.webkitAudioContext)();
    await audio.current.resume();
    navigator.wakeLock?.request('screen').catch(() => {});
    setRunning(true);
    setRun((n) => n + 1);
  }
  async function runEvaluation() {
  try {
    setError('');
    console.clear();
    console.log('Starting 49-recording batch evaluation...');
    await runBatchTest(yamnet.current);
    console.log('Batch evaluation finished.');
  } catch (e) {
    setError(`Batch evaluation failed: ${e.message}`);
    console.error(e);
  }
}
  const blocked = !listening && running
    ? evaluateRules(rulebook, 'fireworks', time, zone.type).ruleId : null;

  return (
    <main className="node">
      <h1>BlindSpot node</h1>
      <p>{ready} · {device.current.deviceId} · {API ? 'cloud' : 'MOCK mode'}</p>

      <section className={`state ${listening ? 'on' : 'off'}`}>
        {listening ? `LISTENING FOR ${active.map((a) => NICE[a]).join(', ').toUpperCase()}` : 'NOT LISTENING'}
        <small>
          {new Date(time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · {zoneId} zone
          {!running && ' · press Start'}
          {blocked && ` · fireworks allowed now (${blocked})`}
        </small>
      </section>

      <div className="row">
        {!running
          ? <button onClick={start} disabled={!yamnet.current}>Start</button>
          : <button onClick={() => { setRunning(false); setFile(null); }}>Stop</button>}
       <label>File mode
  <input type="file" accept="audio/*" disabled={!yamnet.current}
     onChange={(e) => {
  const selected = e.target.files[0] || null;

  builder.current.discard();
  setError('');
  setScores(null);

  if (selected) {
    audio.current ??= new (window.AudioContext || window.webkitAudioContext)();

    audio.current.resume().catch((err) => {
      setError(`Audio activation: ${err.message}`);
    });
  }

  setFile(selected);
  e.target.value = '';
}}/>
</label><button
  onClick={runEvaluation}
  disabled={!yamnet.current || running || !!file}
>
  Run 49-clip evaluation
</button>
{file && <p>Selected file: {file.name} · File test starts automatically.</p>} 
      </div>

      <div className="row">
        {API && (
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="server">Clock from /demo</option>
            <option value="manual">Manual clock</option>
          </select>
        )}
        {!useServer && (
          <>
            <select value={manualTime} onChange={(e) => setManualTime(e.target.value)}>
              {Object.entries(PRESETS).map(([name, iso]) => <option key={iso} value={iso}>{name}</option>)}
            </select>
            <select value={manualZone} onChange={(e) => setManualZone(e.target.value)}>
              {Object.keys(config.zones).map((z) => <option key={z}>{z}</option>)}
            </select>
          </>
        )}
      </div>

      <h2>Privacy meter</h2>
      <dl className="meter">
        <div><dt>Seconds in memory</dt><dd>{Math.round(held + builder.current.secondsHeld())}</dd></div>
        <div><dt>Ordinary audio stored</dt><dd>0 s</dd></div>
        <div><dt>Clips sent</dt><dd>{meter.clips}</dd></div>
        <div><dt>Voice-gated windows</dt><dd>{meter.gated}</dd></div>
      </dl>

      {message && <p className="ok">{message}</p>}
      {error && <p className="bad">{error}</p>}

      {scores && (
        <>
          <h2>Last window ({scores.ms} ms)</h2>
          <table>
            <thead><tr><th>Group</th><th>Top score</th><th>Frames ≥ {config.frame_threshold}</th></tr></thead>
            <tbody>
              {Object.keys(config.labels).map((g) => (
                <tr key={g}><td>{g}</td><td>{scores[g].max.toFixed(2)}</td><td>{scores[g].hits}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
