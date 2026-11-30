import { Suspense, useEffect, useRef, useState } from 'react'
import { download, ext, fmtSize, zipOutputs } from '../lib/util.js'
import ConvertAnimation from './ConvertAnimation.jsx'
import { takePending } from '../lib/handoff.js'
import { SendSheet } from './Transfer.jsx'

const defaults = (tool) => Object.fromEntries((tool.options || []).map((o) => [o.key, o.default]))

function Option({ o, value, set }) {
  const id = `opt-${o.key}`
  if (o.type === 'select')
    return (
      <label className="opt" htmlFor={id}>
        <span>{o.label}</span>
        <div className="chips">
          {o.choices.map((c) => {
            const [v, l] = Array.isArray(c) ? c : [c, c.toUpperCase?.() ?? c]
            return <button type="button" key={v} className={value === v ? 'on' : ''} onClick={() => set(v)}>{l}</button>
          })}
        </div>
      </label>
    )
  if (o.type === 'range')
    return (
      <label className="opt" htmlFor={id}>
        <span>{o.label} <b>{value}{o.unit}</b></span>
        <input id={id} type="range" min={o.min} max={o.max} step={o.step || 1} value={value} onChange={(e) => set(+e.target.value)} />
      </label>
    )
  if (o.type === 'checkbox')
    return (
      <label className="opt check">
        <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} /> <span>{o.label}</span>
      </label>
    )
  return (
    <label className="opt" htmlFor={id}>
      <span>{o.label}</span>
      <input id={id} type={o.type || 'text'} value={value ?? ''} placeholder={o.placeholder} onChange={(e) => set(o.type === 'number' ? +e.target.value : e.target.value)} />
    </label>
  )
}

export default function Workspace({ tool }) {
  const [files, setFiles] = useState([])
  const [opts, setOpts] = useState(() => defaults(tool))
  const [phase, setPhase] = useState('idle') // idle | run | done | error
  const [prog, setProg] = useState({ p: 0, label: '', real: false })
  const [results, setResults] = useState([])
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const [sending, setSending] = useState(false)
  const input = useRef()

  useEffect(() => { const p = takePending(); setFiles(p ? (tool.multiple ? p : p.slice(0, 1)) : []); setOpts(defaults(tool)); setPhase('idle'); setResults([]) }, [tool])

  // Tools that can't report progress get a smooth asymptotic creep so the bar never looks frozen.
  useEffect(() => {
    if (phase !== 'run') return
    const t = setInterval(() => setProg((s) => (s.real ? s : { ...s, p: s.p + (0.92 - s.p) * 0.03 })), 120)
    return () => clearInterval(t)
  }, [phase])

  const add = (list) => {
    const arr = [...list]
    if (!arr.length) return
    setFiles((f) => (tool.multiple ? [...f, ...arr] : arr.slice(0, 1)))
    setPhase('idle')
  }

  useEffect(() => {
    const onPaste = (e) => e.clipboardData?.files?.length && add(e.clipboardData.files)
    addEventListener('paste', onPaste)
    return () => removeEventListener('paste', onPaste)
  })

  const visibleOptions = (tool.options || [])
    .filter((o) => !o.when || o.when(opts, files))
    .map((o) => (typeof o.choices === 'function' ? { ...o, choices: o.choices(opts, files) } : o))

  // Dynamic choices (e.g. "Convert anything"): snap the value to a valid option when files change.
  useEffect(() => {
    for (const o of visibleOptions) {
      if (!o.choices) continue
      const vals = o.choices.map((c) => (Array.isArray(c) ? c[0] : c))
      if (vals.length && !vals.includes(opts[o.key])) setOpts((s) => ({ ...s, [o.key]: vals[0] }))
    }
  })
  const minFiles = tool.min || 1
  const Editor = tool.editor

  async function start() {
    setError('')
    setPhase('run')
    setProg({ p: 0, label: 'Loading engine…', real: false })
    try {
      const out = await tool.run(files, opts, (p, label) =>
        setProg((s) => ({ p: p == null ? s.p : Math.max(0, Math.min(1, p)), label: label ?? s.label, real: p != null || s.real })))
      setProg((s) => ({ ...s, p: 1, label: 'Done!' }))
      await new Promise((r) => setTimeout(r, 450))
      setResults(out)
      setPhase('done')
    } catch (e) {
      console.error(e)
      setError(e?.message || String(e))
      setPhase('error')
    }
  }

  const inSize = files.reduce((a, f) => a + f.size, 0)
  const outSize = results.reduce((a, r) => a + r.blob.size, 0)
  const from = files[0] ? ext(files[0].name) || 'file' : 'file'
  const to = (typeof tool.to === 'function' ? tool.to(opts, files) : tool.to) || from

  if (phase === 'done')
    return (
      <div className="ws done">
        <div className="done-icon">✓</div>
        <h2>Your {results.length > 1 ? `${results.length} files are` : 'file is'} ready</h2>
        {tool.showSaving && inSize > 0 && (
          <p className="saving">{fmtSize(inSize)} → <b>{fmtSize(outSize)}</b> {outSize < inSize ? <em>−{Math.round((1 - outSize / inSize) * 100)}%</em> : <em className="warn">already optimal</em>}</p>
        )}
        <div className="results">
          {results.map((r, i) => (
            <div className="res" key={i}>
              <span className="res-ext">{ext(r.name).toUpperCase() || 'FILE'}</span>
              <span className="res-name">{r.name}<small>{fmtSize(r.blob.size)}{r.note && <> · <span className={/✓/.test(r.note) ? 'ok' : ''}>{r.note}</span></>}</small></span>
              {/^(application\/pdf|image\/|text\/|video\/|audio\/)/.test(r.blob.type) && (
                <button className="btn-ghost sm" onClick={() => window.open(URL.createObjectURL(r.blob), '_blank')}>Preview</button>
              )}
              <button className="btn-dark sm" onClick={() => download(r.blob, r.name)}>Download</button>
            </div>
          ))}
        </div>
        <div className="row">
          {results.length > 1 && (
            <button className="btn-dark" onClick={async () => download(await zipOutputs(results), `${tool.id}-files.zip`)}>Download all (.zip)</button>
          )}
          <button className="btn-ghost" onClick={() => setSending(true)}>📲 Send to device</button>
          <button className="btn-ghost" onClick={() => { setFiles([]); setResults([]); setPhase('idle') }}>Start over</button>
        </div>
        {sending && <SendSheet files={results.map((r) => (r.blob instanceof File && r.blob.name === r.name ? r.blob : new File([r.blob], r.name, { type: r.blob.type })))} onClose={() => setSending(false)} />}
      </div>
    )

  return (
    <div className="ws">
      {phase === 'run' && <ConvertAnimation from={from} to={to} p={prog.p} label={prog.label} color={tool.color} />}
      {!files.length || (tool.multiple && !Editor) ? (
        <div
          className={`drop${drag ? ' drag' : ''}${files.length ? ' compact' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files) }}
          onClick={() => input.current.click()}
        >
          <input ref={input} type="file" hidden accept={tool.accept} multiple={!!tool.multiple} capture={tool.capture} onChange={(e) => { add(e.target.files); e.target.value = '' }} />
          {!files.length && <div className="drop-art" aria-hidden="true"><span /><span /><span /></div>}
          <button type="button" className="btn-dark lg">{files.length ? '+ Add more files' : tool.multiple ? 'Select files' : 'Select file'}</button>
          {!files.length && <p>or drop {tool.multiple ? 'files' : 'a file'} here · any size</p>}
        </div>
      ) : null}

      {files.length > 0 && (
        <>
          {Editor ? (
            <Suspense fallback={<p className="hint center">Loading editor…</p>}><Editor files={files} opts={opts} setOpts={setOpts} tool={tool} /></Suspense>
          ) : (
            <ul className="files">
              {files.map((f, i) => (
                <li key={i}>
                  <span className="res-ext">{ext(f.name).toUpperCase() || 'FILE'}</span>
                  <span className="res-name">{f.name}<small>{fmtSize(f.size)}</small></span>
                  {tool.multiple && files.length > 1 && (
                    <span className="mv">
                      <button aria-label="Move up" disabled={!i} onClick={() => setFiles((a) => { const b = [...a]; [b[i - 1], b[i]] = [b[i], b[i - 1]]; return b })}>↑</button>
                      <button aria-label="Move down" disabled={i === files.length - 1} onClick={() => setFiles((a) => { const b = [...a]; [b[i + 1], b[i]] = [b[i], b[i + 1]]; return b })}>↓</button>
                    </span>
                  )}
                  <button className="x" aria-label={`Remove ${f.name}`} onClick={() => setFiles((a) => a.filter((_, j) => j !== i))}>×</button>
                </li>
              ))}
            </ul>
          )}
          {visibleOptions.length > 0 && !visibleOptions.every((o) => o.choices?.length === 0) && (
            <div className="opts">
              {visibleOptions.map((o) => <Option key={o.key} o={o} value={opts[o.key]} set={(v) => setOpts((s) => ({ ...s, [o.key]: v }))} />)}
            </div>
          )}
          {phase === 'error' && <p className="err">⚠ {error}</p>}
          <div className="row">
            <button className="btn-dark lg go" disabled={files.length < minFiles || phase === 'run'} onClick={start}>
              {tool.action || tool.name} →
            </button>
            {files.length < minFiles && <span className="hint">Add at least {minFiles} files</span>}
            {Editor && <button className="btn-ghost" onClick={() => setFiles([])}>Change file</button>}
          </div>
        </>
      )}
    </div>
  )
}
