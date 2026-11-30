import { useEffect } from 'react'
import { lenis } from '../smooth.js'

// Full-screen overlay: source file "beams" particles into the target file, which fills up with progress.
export default function ConvertAnimation({ from, to, p, label, color }) {
  const pct = Math.round(p * 100)
  // Freeze page scroll and warn before closing the tab while a file is being processed.
  useEffect(() => {
    lenis?.stop()
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    addEventListener('beforeunload', warn)
    return () => { lenis?.start(); removeEventListener('beforeunload', warn) }
  }, [])
  return (
    <div className="conv" data-lenis-prevent role="status" aria-live="polite">
      <div className="conv-card" style={{ '--c': color }}>
        <div className="conv-stage">
          <div className="doc from"><span>{from.toUpperCase()}</span></div>
          <div className="beam" aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.18}s` }} />)}
          </div>
          <div className="doc to" style={{ '--p': p }}>
            <div className="fill"><div className="wave" /></div>
            <span>{to.toUpperCase()}</span>
          </div>
        </div>
        <div className="conv-pct">{pct}<small>%</small></div>
        <div className="conv-bar"><i style={{ transform: `scaleX(${p})` }} /></div>
        <div className="conv-label">{label || 'Working…'}</div>
        <div className="conv-note">Processing on your device — keep this tab open.</div>
      </div>
    </div>
  )
}
