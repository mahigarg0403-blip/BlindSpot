import { useState } from 'react'
import { generateDeviceKey, signReport } from '../shared/crypto.js'
import './report.css'

const API = import.meta.env.VITE_API_URL
const DEMO_SPOT = { latitude: 28.665, longitude: 77.232 }

// Simulated clock if the API has one, else the real time.
async function demoTime() {
  try {
    const r = await fetch(`${API}/api/v1/demo/clock`)
    if (r.ok) return (await r.json()).iso
  } catch { /* use real time */ }
  return new Date().toISOString()
}

const location = () => new Promise(resolve => {
  if (!navigator.geolocation) return resolve(DEMO_SPOT)
  navigator.geolocation.getCurrentPosition(p => resolve(p.coords), () => resolve(DEMO_SPOT), { timeout: 5000 })
})

export default function Report() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function report() {
    setBusy(true)
    setMessage('Sending your report…')
    try {
      const key = generateDeviceKey()
      const [ts, spot] = await Promise.all([demoTime(), location()])
      const body = signReport({
        report_id: crypto.randomUUID(),
        device_id: key.publicKey.slice(0, 16),
        ts,
        sent_at: new Date().toISOString(),
        lat: spot.latitude.toFixed(6),
        lon: spot.longitude.toFixed(6),
        type: 'loud_music',
      }, key)
      const r = await fetch(`${API}/api/v1/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!r.ok) throw new Error(`server said ${r.status}`)
      const result = await r.json()
      const reason = result.reason === 'legal_hours' ? 'music is legal at this hour' : result.reason
      setMessage(result.counted === false ? `Not counted: ${reason}.` : 'Report received.')
    } catch (e) {
      setMessage(`Report not sent (${e.message}). Try again.`)
    }
    setBusy(false)
  }

  return (
    <main className="report">
      <h1>Loud music late at night?</h1>
      <p>Reports count from 10 pm to 6 am. Your name is not asked. Your location is sent with the report.</p>
      <button onClick={report} disabled={busy}>Report loud music</button>
      <p role="status">{message}</p>
    </main>
  )
}
