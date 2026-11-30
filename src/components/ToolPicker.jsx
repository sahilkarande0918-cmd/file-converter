import { TOOLS } from '../tools/registry.js'
import { accepts, setPending } from '../lib/handoff.js'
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
