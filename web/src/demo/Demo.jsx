import { useEffect, useState } from 'react'

const API = import.meta.env.VITE_API_URL
const PRESETS = [
  ['Tue 3 pm', '2026-10-06T15:00:00+05:30'],
  ['Tue 11 pm', '2026-10-06T23:00:00+05:30'],
  ['15 Dec 3 pm', '2026-12-15T15:00:00+05:30'],
  ['7 Nov 9 pm', '2026-11-07T21:00:00+05:30'],
  ['7 Nov 10:30 pm', '2026-11-07T22:30:00+05:30'],
]

async function call(path, body) {
  const r = await fetch(`${API}/api/v1${path}`, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r.json()
}

export default function Demo() {
  const [status, setStatus] = useState('Connecting…')
  const [zones, setZones] = useState([])
  const [zone, setZone] = useState('residential')
  const [note, setNote] = useState('')

  async function refresh() {
    const [c, z, h] = await Promise.all([call('/demo/clock'), call('/demo/zone'), call('/health')])
    setZone(z.zone_id)
    setStatus(`Clock ${c.iso} · Zone ${z.zone_id} · Rules ${h.rules_version}`)
  }

  async function run(action) {
    setNote('Working…')
    try {
      setNote(await action())
      await refresh()
    } catch (e) {
      setNote(`Failed: ${e.message}`)
    }
  }

  useEffect(() => {
    run(async () => {
      const g = await call('/zones')
      setZones(g.features.map(f => f.properties.zone_id))
      return ''
    })
  }, [])

  const simulate = () => run(() => new Promise((resolve, reject) => {
    const send = ({ latitude, longitude }) =>
      call('/demo/simulate-reports', { count: 7, lat: latitude, lon: longitude })
        .then(r => resolve(`Simulated: ${r.counted} counted ${r.refused.join(', ')}`), reject)
    const spot = { latitude: 28.665, longitude: 77.232 }
    if (!navigator.geolocation) return send(spot)
    navigator.geolocation.getCurrentPosition(p => send(p.coords), () => send(spot), { timeout: 5000 })
  }))

  return (
    <main style={{ maxWidth: '32rem', margin: '0 auto', padding: '1rem' }}>
      <h1 style={{ fontSize: '2rem' }}>Demo control</h1>
      <p>{status}</p>
      {PRESETS.map(([label, iso]) => (
        <button key={label} onClick={() => run(async () => { await call('/demo/clock', { iso, zone_id: zone }); return label })}>{label}</button>
      ))}
      <p>
        <label>Zone{' '}
          <select value={zone} onChange={e => run(async () => {
  const zone_id = e.target.value
  await call('/demo/zone', { zone_id })
  const c = await call('/demo/clock')
  await call('/demo/clock', { iso: c.iso, zone_id })
  return 'Zone set'
})}>
            {zones.map(z => <option key={z}>{z}</option>)}
          </select>
        </label>
      </p>
      <button onClick={simulate}>Simulate 7 neighbours (simulated)</button>{' '}
      <button onClick={() => run(async () => { await call('/demo/reset', {}); return 'Incidents cleared' })}>Reset</button>
      <p role="status">{note}</p>
    </main>
  )
}
