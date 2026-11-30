import { useEffect, useMemo, useState } from 'react'
import { CATS, TOOLS } from '../tools/registry.js'
import { Link, go } from '../router.jsx'
import { scrollToTarget } from '../smooth.js'
import Badge from './Badge.jsx'

const G = {
  doc: <><rect x="14" y="12" width="44" height="5" rx="2.5" /><rect x="14" y="23" width="36" height="5" rx="2.5" /><rect x="14" y="34" width="40" height="5" rx="2.5" /><rect x="14" y="45" width="26" height="5" rx="2.5" /></>,
  img: <><circle cx="24" cy="22" r="7" /><path d="M8 58 28 34l12 14 8-9 16 19z" /></>,
  play: <path d="M24 14v40l32-20z" />,
  wave: <>{[10, 22, 34, 18, 40, 26, 14, 30, 20].map((h, i) => <rect key={i} x={6 + i * 7} y={36 - h / 2} width="4" height={h} rx="2" />)}</>,
  grid: <>{[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={8 + c * 19} y={10 + r * 13} width="16" height="10" rx="2" />))}</>,
  slide: <><rect x="8" y="12" width="56" height="34" rx="4" /><rect x="30" y="50" width="12" height="8" rx="2" /></>,
}

const FAN = [
  { t: 'PDF', sub: 'Document', g: 'doc', bg: 'linear-gradient(150deg,#ff6b5b,#d7261e)', x: -3, r: -13, y: 34, s: 0.84 },
  { t: 'DOCX', sub: 'Word', g: 'doc', bg: 'linear-gradient(150deg,#7fb2ff,#2456c9)', x: -2, r: -8, y: 14, s: 0.9 },
  { t: 'JPG', sub: 'Image', g: 'img', bg: 'linear-gradient(150deg,#ffe066,#f5a900)', x: -1, r: -3, y: 4, s: 0.96, dark: 1 },
  { t: 'MP4', sub: 'Video', g: 'play', bg: 'linear-gradient(150deg,#ff9a3c,#ff3d2e 60%,#2b2bd9)', x: 0, r: 0, y: 0, s: 1.06 },
  { t: 'PPTX', sub: 'Slides', g: 'slide', bg: 'linear-gradient(150deg,#ffb199,#ff4f2e)', x: 1, r: 3, y: 4, s: 0.96 },
  { t: 'MP3', sub: 'Audio', g: 'wave', bg: 'linear-gradient(150deg,#1d1d1f,#3a3a40)', x: 2, r: 8, y: 14, s: 0.9 },
  { t: 'XLSX', sub: 'Sheet', g: 'grid', bg: 'linear-gradient(150deg,#5be39b,#178a4c)', x: 3, r: 13, y: 34, s: 0.84 },
]

function Hero() {
  return (
    <section className="hero">
      <h1 className="hero-title" data-reveal>
        A place to convert <br className="br-d" />every file you own.
      </h1>
      <div className="fan-wrap" data-progress="600">
        <span className="bubble blue" data-speed="-0.06">@pdf → pptx</span>
        <span className="bubble green" data-speed="-0.1">@mov → mp4</span>
        <div className="fan">
          {FAN.map((c, i) => (
            <div key={c.t} className="fan-slot" style={{ '--x': c.x, '--r': c.r, '--y': c.y, '--s': c.s, zIndex: 10 - Math.abs(c.x), '--d': `${i * 70}ms` }}>
              <div className="fan-par" data-speed={(Math.abs(c.x) * 0.025).toFixed(3)}>
                <div className={`fc${c.dark ? ' dark' : ''}${c.x > 0 ? ' right' : ''}`} style={{ background: c.bg }}>
                  <svg viewBox="0 0 72 64" className="fc-g" aria-hidden="true">{G[c.g]}</svg>
                  <div className="fc-t"><b>{c.t}</b><small>{c.sub}</small></div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <p className="hero-sub" data-reveal>
        Convert, compress and edit PDFs, Office files, images, video and audio — right in your browser. No uploads, no size limits.
      </p>
      <div className="hero-cta" data-reveal>
        <a href="#tools" className="btn-dark" onClick={(e) => { e.preventDefault(); scrollToTarget('#tools') }}>Start converting — free</a>
        <a href="#why" className="btn-text" onClick={(e) => { e.preventDefault(); scrollToTarget('#why') }}>Read more</a>
      </div>
    </section>
  )
}

function Tools() {
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  useEffect(() => {
    const f = (e) => { setCat(e.detail); setQ('') }
    addEventListener('fc:cat', f)
    return () => removeEventListener('fc:cat', f)
  }, [])
  // If you've scrolled deep into the list, jump back to its top so the filtered results are visible.
  const toGrid = () => {
    const grid = document.querySelector('#tools .grid')
    const bar = document.querySelector('#tools .tool-bar')
    if (grid && bar && grid.getBoundingClientRect().top < bar.offsetHeight) scrollToTarget(grid, false, -(bar.offsetHeight + 10))
  }
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return TOOLS.filter((t) => (s ? `${t.name} ${t.desc} ${t.id}`.toLowerCase().includes(s) : cat === 'all' || t.cat === cat || t.cats?.includes(cat)))
  }, [cat, q])
  return (
    <section id="tools" className="frame tools">
      <div className="sec-head" data-reveal>
        <h2>Every tool you need to work with files</h2>
        <span className="count">{TOOLS.length} tools</span>
        <p>All of them free, all of them private. Pick one and drop your files in.</p>
      </div>
      <div className="tool-bar">
        <div className="tabs" role="tablist">
          {CATS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={!q && cat === k} className={!q && cat === k ? 'on' : ''} onClick={() => { setCat(k); setQ(''); toGrid() }}>{label}</button>
          ))}
        </div>
        <input id="tool-search" className="search" type="search" placeholder="Search tools…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="grid">
        {list.map((t, i) => (
          <Link key={t.id} to={t.href || `/tool/${t.id}`} className="tool-card" style={{ '--d': `${Math.min(i, 12) * 30}ms` }}>
            <Badge tool={t} />
            <h3>{t.name}</h3>
            <p>{t.desc}</p>
          </Link>
        ))}
        {!list.length && <p className="empty">No tool matches “{q}”. Try <button className="btn-text" onClick={() => go('/tool/converter')}>Convert anything</button>.</p>}
      </div>
    </section>
  )
}

const WHY = [
  ['∞', 'No size limits', 'Files are processed on your device, so there is no upload cap. Big videos, huge PDFs — go ahead.'],
  ['◎', 'Private by design', 'Your files never leave your browser. Nothing is uploaded, stored or seen by anyone.'],
  ['▣', 'Works everywhere', 'iPhone, Android, iPad, Windows, Mac, Linux — any modern browser, no install needed.'],
  ['⚡', 'Fast & free', 'WebAssembly engines (FFmpeg, PDF.js) run at near-native speed. No sign-up, no watermark.'],
]

function Why() {
  return (
    <section id="why" className="frame why">
      <div className="sec-head" data-reveal>
        <h2>Built different.</h2>
        <p>Other converters upload your files to their servers. We don’t.</p>
      </div>
      <div className="why-grid">
        {WHY.map(([icon, h, p], i) => (
          <div key={h} className="why-card" data-reveal style={{ transitionDelay: `${i * 80}ms` }}>
            <span className="why-i">{icon}</span>
            <h3>{h}</h3>
            <p>{p}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

export default function Home({ nav }) {
  return (
    <>
      <div className="frame main">
        {nav}
        <Hero />
      </div>
      <Tools />
      <Why />
    </>
  )
}
