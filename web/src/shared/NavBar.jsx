import { Link, useLocation } from 'react-router-dom'

const links = [
  ['/node', 'Listen'],
  ['/report', 'Report'],
  ['/dashboard', 'Inspector'],
  ['/demo', 'Demo'],
]

export default function NavBar({ showBrand = true, rightSlot = null }) {
  const { pathname } = useLocation()

  return (
    <nav
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 6,
        padding: '10px 16px',
        background: 'rgba(16, 20, 19, 0.92)',
        backdropFilter: 'blur(10px)',
        borderBottom: '1px solid #232a28',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      {showBrand && (
        <strong
          style={{
            color: '#eef2f1',
            marginRight: 'auto',
            fontSize: 15,
            letterSpacing: '-0.01em',
          }}
        >
          Blindspot
        </strong>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginRight: showBrand ? 0 : 'auto' }}>
        {links.map(([to, label]) => {
          const active = pathname === to || pathname.startsWith(`${to}/`)
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              style={{
                color: active ? '#e6fffb' : '#9aa5a1',
                background: active ? '#115e59' : '#161b1a',
                border: `1px solid ${active ? '#14b8a6' : '#262e2c'}`,
                padding: '6px 12px',
                borderRadius: 999,
                fontSize: 13.5,
                fontWeight: active ? 600 : 500,
                textDecoration: 'none',
                lineHeight: 1.2,
              }}
            >
              {label}
            </Link>
          )
        })}
      </div>

      {rightSlot}
    </nav>
  )
}