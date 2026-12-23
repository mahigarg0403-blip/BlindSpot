import { useState } from 'react'

export default function Report() {
  const [status, setStatus] = useState('not tested')

  async function testMic() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach(t => t.stop())
      setStatus('mic OK')
    } catch (e) {
      setStatus('mic failed: ' + e.name)
    }
  }

  return (
    <>
      <h1>Blindspot: Report</h1>
      <button onClick={testMic}>Test mic</button>
      <p>{status}</p>
    </>
  )
}