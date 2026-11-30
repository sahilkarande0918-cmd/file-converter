import { useEffect, useRef, useState } from 'react'
import { openJs, renderPage } from '../lib/pdfjs.js'
import { toBlob } from '../lib/image.js'

// Thumbnail grid for Organize PDF: drag (or arrows) to reorder, rotate, delete.
export default function PageGrid({ files, opts, setOpts }) {
  const [thumbs, setThumbs] = useState([])
  const [err, setErr] = useState('')
  const dragFrom = useRef(null)
  const order = opts.order || []
  const set = (o) => setOpts((s) => ({ ...s, order: o }))

  useEffect(() => {
    let dead = false
    const urls = []
    ;(async () => {
      try {
        const js = await openJs(files[0])
        set(Array.from({ length: js.numPages }, (_, i) => ({ i, rot: 0 })))
        for (let i = 0; i < js.numPages && !dead; i++) {
          const c = await renderPage(js, i, 0.35)
          const url = URL.createObjectURL(await toBlob(c, 'image/jpeg', 0.7))
          urls.push(url)
          setThumbs((t) => { const n = [...t]; n[i] = url; return n })
        }
      } catch (e) { setErr(e.message) }
    })()
    return () => { dead = true; urls.forEach(URL.revokeObjectURL) }
  }, [files])

  const move = (from, to) => {
    if (to < 0 || to >= order.length || from === to) return
    const n = [...order]
    n.splice(to, 0, n.splice(from, 1)[0])
    set(n)
  }

  if (err) return <p className="err">⚠ {err}</p>
  return (
    <>
      <p className="hint center">{order.length} pages · drag to reorder · ↻ rotate · × delete</p>
      <div className="pages">
        {order.map((o, k) => (
          <div
            key={`${o.i}-${k}`}
            className="pg"
            draggable
            onDragStart={() => (dragFrom.current = k)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => move(dragFrom.current, k)}
          >
            <div className="pg-img">
              {thumbs[o.i] ? <img src={thumbs[o.i]} alt={`Page ${o.i + 1}`} style={{ transform: `rotate(${o.rot}deg)` }} draggable={false} /> : <span className="pg-load" />}
            </div>
            <div className="pg-bar">
              <button aria-label="Move left" onClick={() => move(k, k - 1)}>←</button>
              <b>{o.i + 1}</b>
              <button aria-label="Move right" onClick={() => move(k, k + 1)}>→</button>
            </div>
            <div className="pg-tools">
              <button aria-label="Rotate" onClick={() => set(order.map((p, j) => (j === k ? { ...p, rot: (p.rot + 90) % 360 } : p)))}>↻</button>
              <button aria-label="Delete page" onClick={() => set(order.filter((_, j) => j !== k))}>×</button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
