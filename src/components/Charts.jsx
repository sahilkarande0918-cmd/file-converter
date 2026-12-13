// Tiny SVG charts (no chart library): score gauge, per-paragraph bars, sentence-rhythm line.
export const scoreColor = (p) => (p >= 70 ? '#e5322d' : p >= 35 ? '#f59e0b' : '#22a35a')

export function Gauge({ value, label, size = 170, sub }) {
  const r = 70, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value))
  return (
    <div className="gauge" style={{ width: size }}>
      <svg viewBox="0 0 180 180" width={size} height={size} role="img" aria-label={`${label}: ${v}%`}>
        <circle cx="90" cy="90" r={r} fill="none" stroke="rgba(0,0,0,.07)" strokeWidth="16" />
        <circle cx="90" cy="90" r={r} fill="none" stroke={scoreColor(v)} strokeWidth="16" strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`} transform="rotate(-90 90 90)" style={{ transition: 'stroke-dasharray 1s cubic-bezier(.22,1,.36,1)' }} />
        <text x="90" y="92" textAnchor="middle" fontSize="40" fontWeight="700" letterSpacing="-2" fill="currentColor">{v}%</text>
        <text x="90" y="118" textAnchor="middle" fontSize="12" fill="#6d6d6a">{sub || 'AI likelihood'}</text>
      </svg>
      <div className="gauge-label">{label}</div>
    </div>
  )
}

// Per-paragraph AI score bars; optional "after" values drawn as a second, darker bar.
export function ParagraphBars({ before, after, onPick }) {
  const rows = before.map((b, i) => [i, b, after?.[i]]).filter(([, b]) => b != null)
  const w = Math.max(rows.length * 22, 280)
  return (
    <div className="chart-scroll">
      <svg viewBox={`0 0 ${w} 150`} width={w} height="150" role="img" aria-label="AI score per paragraph">
        {[0, 50, 100].map((g) => <line key={g} x1="0" x2={w} y1={130 - g * 1.2} y2={130 - g * 1.2} stroke="rgba(0,0,0,.06)" />)}
        {rows.map(([i, b, a], k) => {
          const x = k * 22 + 4
          const hb = Math.max(2, b * 120), ha = a != null ? Math.max(2, a * 120) : 0
          return (
            <g key={i} onClick={() => onPick?.(i)} style={{ cursor: onPick ? 'pointer' : 'default' }}>
              <title>{`Paragraph ${i + 1}: ${Math.round(b * 100)}%${a != null ? ` → ${Math.round(a * 100)}%` : ''}`}</title>
              <rect x={x} y={130 - hb} width={a != null ? 8 : 16} height={hb} rx="3" fill={scoreColor(b * 100)} opacity={a != null ? 0.35 : 1} />
              {a != null && <rect x={x + 9} y={130 - ha} width="8" height={ha} rx="3" fill={scoreColor(a * 100)} />}
            </g>
          )
        })}
        <text x="0" y="146" fontSize="10" fill="#6d6d6a">Paragraph 1 →</text>
      </svg>
    </div>
  )
}

// Sentence lengths in order: humans zig-zag, AI text tends to stay flat.
export function Rhythm({ series }) {
  const W = 320, H = 90
  const max = Math.max(30, ...series.flat())
  const path = (s) => s.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, s.length - 1)) * W},${H - (v / max) * (H - 8)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label="Sentence length rhythm">
      {series.map((s, k) => s.length > 1 && <path key={k} d={path(s.slice(0, 120))} fill="none" stroke={k ? '#22a35a' : '#e5322d'} strokeWidth="2" vectorEffect="non-scaling-stroke" opacity={k ? 1 : series.length > 1 ? 0.5 : 1} />)}
    </svg>
  )
}
