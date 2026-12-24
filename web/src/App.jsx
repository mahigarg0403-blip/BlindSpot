import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import Node from './node/Node.jsx'
import Dashboard from './dashboard/Dashboard.jsx'
import Report from './resident/Report.jsx'
import Demo from './demo/Demo.jsx'
import NavBar from './shared/NavBar.jsx'

function AppShell() {
  const { pathname } = useLocation()
  const isDashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/')

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        background: '#0d1110',
      }}
    >
      <NavBar showBrand={!isDashboard} />
      <main style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <Routes>
          <Route path="/node" element={<Node />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/report" element={<Report />} />
          <Route path="/demo" element={<Demo />} />
        </Routes>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  )
}