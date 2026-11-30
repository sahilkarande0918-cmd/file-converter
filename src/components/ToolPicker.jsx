import { useEffect, useState } from 'react'
import { TOOLS } from '../tools/registry.js'
import { accepts, readShared, setPending } from '../lib/handoff.js'
import { go } from '../router.jsx'
import { ext, fmtSize } from '../lib/util.js'
import Badge from './Badge.jsx'

// "What do you want to do with these files?" — tools that accept every file, best matches first.
export function ToolPicker({ files, title }) {
  const fits = TOOLS.filter((t) => !t.href && files.every((f) => accepts(t, f)))
  const specific = fits.filter((t) => t.accept)
  const general = fits.filter((t) => !t.accept)
  const open = (t) => { setPending(files); go(`/tool/${t.id}`) }
  return (
    <div className="ws">
      <h2 className="pick-title">{title}</h2>
      <ul className="files">
        {files.map((f, i) => (
          <li key={i}>
            <span className="res-ext">{ext(f.name).toUpperCase() || 'FILE'}</span>
            <span className="res-name">{f.name}<small>{fmtSize(f.size)}</small></span>
          </li>
        ))}
      </ul>
      <div className="grid">
        {[...specific, ...general].map((t, i) => (
          <button key={t.id} className="tool-card" style={{ '--d': `${Math.min(i, 12) * 30}ms`, textAlign: 'left' }} onClick={() => open(t)}>
            <Badge tool={t} />
            <h3>{t.name}</h3>
            <p>{t.desc}</p>
          </button>
        ))}
      </div>
    </div>
  )
}

export default function SharePage() {
  const [files, setFiles] = useState(null)
  useEffect(() => { readShared().then(setFiles, () => setFiles([])) }, [])
  return (
    <>
      <section className="tool-head">
        <h1>Shared to File-Converter</h1>
        <p>Pick what to do — everything happens on this device.</p>
      </section>
      {files === null ? <p className="hint center">Loading shared files…</p>
        : files.length ? <ToolPicker files={files} title={`${files.length} file${files.length > 1 ? 's' : ''} received`} />
        : <p className="hint center">Nothing was shared. On Android, install the app, then use Share → File-Converter from any app.</p>}
    </>
  )
}
