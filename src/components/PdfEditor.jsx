import { useEffect, useRef, useState } from 'react'
import { openJs, renderPage } from '../lib/pdfjs.js'
import { toBlob } from '../lib/image.js'

// Shared visual editor for Edit / Sign / Redact. Items are stored in page-relative
// fractions: { page, type: 'text'|'rect'|'image', x, y, w, h, ... } → opts.items.
const TOOLSETS = {
  edit: [['text', 'T  Text'], ['whiteout', '▭ White-out'], ['highlight', '▬ Highlight'], ['rect', '■ Box']],
  sign: [['signature', '✍ Signature'], ['text', 'T  Text'], ['date', '📅 Date']],
  redact: [['redact', '█ Redact area']],
}
const RECT_FILL = { whiteout: '#ffffff', highlight: 'rgba(255,230,0,.45)', rect: null, redact: '#000000' }

// Crop a canvas to its non-transparent pixels (+ small padding); null if empty.
function trim(c) {
  const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
  let x0 = width, y0 = height, x1 = -1, y1 = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0) return null
  const pad = 8
  const out = document.createElement('canvas')
  out.width = x1 - x0 + pad * 2
  out.height = y1 - y0 + pad * 2
  out.getContext('2d').drawImage(c, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

function SignaturePad({ onDone, onCancel }) {
  const ref = useRef()
  const [typed, setTyped] = useState('')
  const [tab, setTab] = useState('draw')
  const drawing = useRef(false)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    c.width = c.offsetWidth * 2
    c.height = c.offsetHeight * 2
    const x = c.getContext('2d')
    x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#10204a'
  }, [tab])
  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2] }
  function finish() {
    let c = ref.current
    if (tab === 'type') {
      if (!typed.trim()) return
      c = document.createElement('canvas')
      const x = c.getContext('2d')
      x.font = '120px Caveat, "Segoe Script", cursive'
      c.width = x.measureText(typed).width + 40; c.height = 170
      x.font = '120px Caveat, "Segoe Script", cursive'; x.fillStyle = '#10204a'; x.textBaseline = 'middle'
      x.fillText(typed, 20, 90)
    }
    c = trim(c)
    if (!c) return
    onDone(c.toDataURL('image/png'), c.width / c.height)
  }
  return (
    <div className="sigpad" data-lenis-prevent>
      <div className="sig-card">
        <div className="chips">
          <button className={tab === 'draw' ? 'on' : ''} onClick={() => setTab('draw')}>Draw</button>
          <button className={tab === 'type' ? 'on' : ''} onClick={() => setTab('type')}>Type</button>
        </div>
        {tab === 'draw' ? (
          <canvas
            ref={ref}
            className="sig-canvas"
            onPointerDown={(e) => { drawing.current = true; const x = ref.current.getContext('2d'); x.beginPath(); x.moveTo(...pos(e)); e.target.setPointerCapture(e.pointerId) }}
            onPointerMove={(e) => { if (!drawing.current) return; const x = ref.current.getContext('2d'); x.lineTo(...pos(e)); x.stroke() }}
            onPointerUp={() => (drawing.current = false)}
          />
        ) : (
          <input className="sig-type" autoFocus placeholder="Type your name" value={typed} onChange={(e) => setTyped(e.target.value)} />
        )}
        <div className="row">
          {tab === 'draw' && <button className="btn-ghost" onClick={() => ref.current.getContext('2d').clearRect(0, 0, 9999, 9999)}>Clear</button>}
          <button className="btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="btn-dark" onClick={finish}>Use signature</button>
        </div>
      </div>
    </div>
  )
}

export default function PdfEditor({ files, opts, setOpts, tool }) {
  const tools = TOOLSETS[tool.editorMode]
  const [pages, setPages] = useState([])
  const [active, setActive] = useState(tools[0][0])
  const [pad, setPad] = useState(false)
  const [sig, setSig] = useState(null) // { url, ratio }
  const [color, setColor] = useState('#111111')
  const [size, setSize] = useState(16)
  const [draft, setDraft] = useState(null)
  const [err, setErr] = useState('')
  const items = opts.items || []
  const setItems = (fn) => setOpts((s) => ({ ...s, items: fn(s.items || []) }))

  useEffect(() => {
    let dead = false
    const urls = []
    setOpts((s) => ({ ...s, items: [] }))
    ;(async () => {
      try {
        const js = await openJs(files[0])
        for (let i = 0; i < js.numPages && !dead; i++) {
          const pg = await js.getPage(i + 1)
          const vp = pg.getViewport({ scale: 1 })
          const c = await renderPage(js, i, 1.6)
          const url = URL.createObjectURL(await toBlob(c, 'image/jpeg', 0.85))
          urls.push(url)
          setPages((p) => [...p, { url, wPt: vp.width, hPt: vp.height }])
        }
      } catch (e) { setErr(e.message) }
    })()
    return () => { dead = true; urls.forEach(URL.revokeObjectURL); setPages([]) }
  }, [files])

  const frac = (e, el) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] }

  function down(e, pi) {
    if (e.target.closest('.it')) return
    const el = e.currentTarget
    const [fx, fy] = frac(e, el)
    const page = pages[pi]
    if (active === 'text' || active === 'date') {
      const text = active === 'date' ? new Date().toLocaleDateString() : ''
      const id = Date.now()
      setItems((a) => [...a, { id, page: pi, type: 'text', x: fx, y: fy, text, size, color, hPt: page.hPt }])
      setTimeout(() => document.getElementById(`it-${id}`)?.focus(), 30)
      return
    }
    if (active === 'signature') {
      if (!sig) { setPad(true); return }
      const w = 0.28, h = (w * page.wPt) / page.hPt / sig.ratio
      setItems((a) => [...a, { id: Date.now(), page: pi, type: 'image', x: fx - w / 2, y: fy - h / 2, w, h, url: sig.url }])
      return
    }
    el.setPointerCapture(e.pointerId)
    setDraft({ page: pi, x0: fx, y0: fy, x: fx, y: fy, w: 0, h: 0, el })
  }
  function move(e) {
    if (!draft) return
    const [fx, fy] = frac(e, draft.el)
    setDraft((d) => ({ ...d, x: Math.min(d.x0, fx), y: Math.min(d.y0, fy), w: Math.abs(fx - d.x0), h: Math.abs(fy - d.y0) }))
  }
  function up() {
    if (draft && draft.w > 0.005 && draft.h > 0.005) {
      const { page, x, y, w, h } = draft
      setItems((a) => [...a, { id: Date.now(), page, type: 'rect', kind: active, x, y, w, h, fill: RECT_FILL[active] ?? color, border: active === 'rect' ? color : null }])
    }
    setDraft(null)
  }

  // drag existing item
  function dragItem(e, it) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return
    e.stopPropagation()
    const el = e.currentTarget.parentElement
    const r = el.getBoundingClientRect()
    const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y
    const mv = (ev) => setItems((a) => a.map((o) => (o.id === it.id ? { ...o, x: ox + (ev.clientX - sx) / r.width, y: oy + (ev.clientY - sy) / r.height } : o)))
    const end = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end) }
    addEventListener('pointermove', mv)
    addEventListener('pointerup', end)
  }

  if (err) return <p className="err">⚠ {err}</p>
  return (
    <div className="editor">
      <div className="ed-bar">
        <div className="chips">
          {tools.map(([k, l]) => <button key={k} className={active === k ? 'on' : ''} onClick={() => { setActive(k); if (k === 'signature' && !sig) setPad(true) }}>{l}</button>)}
        </div>
        {tool.editorMode !== 'redact' && (
          <div className="ed-style">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color" />
            <label>Size <input type="range" min="8" max="48" value={size} onChange={(e) => setSize(+e.target.value)} /></label>
          </div>
        )}
        {sig && active === 'signature' && <button className="btn-text" onClick={() => setPad(true)}>Change signature</button>}
        <span className="hint">{items.length} item{items.length === 1 ? '' : 's'}{items.length > 0 && <> · <button className="btn-text" onClick={() => setItems((a) => a.slice(0, -1))}>Undo</button></>}</span>
      </div>
      <p className="hint center">
        {active === 'text' || active === 'date' ? 'Tap the page where the text should go.' : active === 'signature' ? 'Tap the page to place your signature. Drag to move it.' : 'Drag on the page to draw an area.'}
      </p>
      <div className="ed-pages">
        {pages.map((p, pi) => (
          <div key={pi} className={`ed-page tool-${active}`} style={{ aspectRatio: `${p.wPt} / ${p.hPt}` }} onPointerDown={(e) => down(e, pi)} onPointerMove={move} onPointerUp={up}>
            <img src={p.url} alt={`Page ${pi + 1}`} draggable={false} />
            {items.filter((it) => it.page === pi).map((it) => (
              <div
                key={it.id}
                className={`it it-${it.type}`}
                style={{ left: `${it.x * 100}%`, top: `${it.y * 100}%`, width: it.w ? `${it.w * 100}%` : undefined, height: it.h ? `${it.h * 100}%` : undefined, background: it.type === 'rect' ? it.fill || 'transparent' : undefined, outline: it.border ? `2px solid ${it.border}` : undefined }}
                onPointerDown={(e) => dragItem(e, it)}
              >
                {it.type === 'text' && (
                  <input
                    id={`it-${it.id}`}
                    value={it.text}
                    placeholder="Type…"
                    style={{ color: it.color, fontSize: `${(it.size / it.hPt) * 100}cqh`, width: `${Math.max(4, it.text.length + 1)}ch` }}
                    onChange={(e) => setItems((a) => a.map((o) => (o.id === it.id ? { ...o, text: e.target.value } : o)))}
                  />
                )}
                {it.type === 'image' && <img src={it.url} alt="Signature" draggable={false} />}
                <button className="it-x" aria-label="Remove" onPointerDown={(e) => e.stopPropagation()} onClick={() => setItems((a) => a.filter((o) => o.id !== it.id))}>×</button>
              </div>
            ))}
            {draft?.page === pi && <div className="it draft" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />}
          </div>
        ))}
        {!pages.length && <p className="hint center"><span className="pg-load" /> Loading pages…</p>}
      </div>
      {pad && <SignaturePad onCancel={() => setPad(false)} onDone={(url, ratio) => { setSig({ url, ratio }); setPad(false); setActive('signature') }} />}
    </div>
  )
}
