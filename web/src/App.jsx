import { BrowserRouter, Routes, Route, Link } from 'react-router-dom'
import Node from './node/Node.jsx'
import Dashboard from './dashboard/Dashboard.jsx'
import Report from './resident/Report.jsx'
import Demo from './demo/Demo.jsx'

export default function App() {
  return (
    <BrowserRouter>
      <nav>
        <Link to="/node">Node</Link> | <Link to="/dashboard">Dashboard</Link> |{' '}
        <Link to="/report">Report</Link> | <Link to="/demo">Demo</Link>
        <Link to="/demo" style={{ position: 'fixed', bottom: 8, left: 8, zIndex: 9999,
  padding: '4px 10px', borderRadius: 6, background: '#111', color: '#fff' }}>
  Menu
</Link>
      </nav>
      <Routes>
        <Route path="/node" element={<Node />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/report" element={<Report />} />
        <Route path="/demo" element={<Demo />} />
      </Routes>
    </BrowserRouter>
  )
}
