import { useEffect, useState } from 'react'
import { Link, go } from '../router.jsx'
import { scrollToTarget } from '../smooth.js'

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="File-Converter home">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M4 9h12l-3.5-3.5M20 15H8l3.5 3.5" fill="none" stroke="#2fc79d" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>File-Converter</span>
    </Link>
  )
}

const toTools = (cat) => (e) => {
  e.preventDefault()
  if (location.pathname !== '/') go('/')
  if (cat) dispatchEvent(new CustomEvent('fc:cat', { detail: cat }))
  setTimeout(() => scrollToTarget('#tools'), 60)
}

export default function Nav() {
  const [open, setOpen] = useState(false)
  const [installable, setInstallable] = useState(!!window.__installPrompt)
  useEffect(() => {
    const f = () => setInstallable(true)
    addEventListener('fc:installable', f)
    return () => removeEventListener('fc:installable', f)
  }, [])
  const links = [
    ['Get Started', toTools('all')],
    ['Convert', () => go('/tool/converter')],
    ['Compress', () => go('/tool/compress')],
    ['PDF Tools', toTools('pdf')],
    ['Video & Audio', toTools('media')],
    ['Images', toTools('image')],
  ]
  return (
    <header className="nav">
      <Logo />
      <nav className={open ? 'links open' : 'links'} onClick={() => setOpen(false)}>
        {links.map(([label, fn], i) => (
          <a key={label} href="/#tools" onClick={(e) => { e.preventDefault(); fn(e) }} className={i === 1 ? 'dot' : ''}>
            {label}
          </a>
        ))}
      </nav>
      <div className="nav-icons">
        {installable && (
          <button className="install" onClick={async () => { const p = window.__installPrompt; p.prompt(); await p.userChoice; window.__installPrompt = null; setInstallable(false) }}>
            Install app
          </button>
        )}
        <button className="circle" aria-label="Search tools" onClick={(e) => { toTools()(e); setTimeout(() => document.getElementById('tool-search')?.focus({ preventScroll: true }), 700) }}>
          <svg viewBox="0 0 24 24" width="14" height="14"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <button className="circle menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" width="14" height="14"><path d={open ? 'M6 6l12 12M18 6 6 18' : 'M4 8h16M4 16h16'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </div>
    </header>
  )
}
