import { useEffect, useRef, useState } from 'react'
import { startSending, receive } from '../lib/p2p.js'
import { download, ext, fmtSize, zipOutputs } from '../lib/util.js'
import { go } from '../router.jsx'
import { ToolPicker } from './ToolPicker.jsx'

// QR + code sheet shown while files are offered to another device.
export function SendSheet({ files, onClose }) {
  const [state, setState] = useState({ status: 'starting' })
  const [link, setLink] = useState(null)
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let stop = () => {}, dead = false
    ;(async () => {
      try {
        const s = await startSending(files, (st) => !dead && setState(st))
        stop = s.stop
        if (dead) return stop()
        setLink(s)
        setState({ status: 'waiting' })
        const QR = (await import('qrcode')).default
        setQr(await QR.toDataURL(s.url, { margin: 1, width: 440, color: { dark: '#0d0d0d', light: '#ffffff' } }))
      } catch (e) { !dead && setState({ status: 'error', error: e.message }) }
    })()
    return () => { dead = true; stop() }
  }, [files])

  const total = files.reduce((a, f) => a + f.size, 0)
  const pct = Math.round((state.p || 0) * 100)
  return (
    <div className="sheet" data-lenis-prevent onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-card">
        <button className="sheet-x" aria-label="Close" onClick={onClose}>×</button>
        <h2>Send to another device</h2>
        <p className="hint">{files.length} file{files.length > 1 ? 's' : ''} · {fmtSize(total)} · goes straight device-to-device, encrypted</p>
        {state.status === 'error' ? <p className="err">⚠ {state.error}</p>
          : !link ? <div className="qr-box"><span className="pg-load" /></div>
          : state.status === 'sending' || state.status === 'sent' ? (
            <div className="xfer">
              <div className="conv-pct">{state.status === 'sent' ? '✓' : <>{pct}<small>%</small></>}</div>
              <div className="conv-bar"><i style={{ transform: `scaleX(${state.status === 'sent' ? 1 : state.p || 0})` }} /></div>
              <p>{state.status === 'sent' ? 'Sent! You can send to another device with the same code.' : 'Sending…'}</p>
            </div>
          ) : (
            <>
              <div className="qr-box">{qr ? <img src={qr} alt="QR code to receive the files" /> : <span className="pg-load" />}</div>
              <p className="scan">Scan with the other device’s camera, or open <b>{location.host}/receive</b> and enter</p>
              <div className="code">{link.code.toUpperCase().replace(/(.{4})/, '$1 ')}</div>
              <div className="row">
                <button className="btn-ghost sm" onClick={async () => { await navigator.clipboard?.writeText(link.url); setCopied(true) }}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
                {navigator.share && <button className="btn-ghost sm" onClick={() => navigator.share({ title: 'Files for you', url: link.url }).catch(() => {})}>Share link</button>}
              </div>
              <p className="hint">Keep this page open until the transfer finishes.</p>
            </>
          )}
      </div>
    </div>
  )
}

export function SendPage() {
  const [files, setFiles] = useState([])
  const [open, setOpen] = useState(false)
  const input = useRef()
  return (
    <>
      <section className="tool-head">
        <span className="badge" style={{ '--c': '#2f7cf6', width: 56, height: 56, fontSize: 16 }}>QR</span>
        <h1>Send to Device</h1>
        <p>Beam files from this device to a phone, tablet or computer by scanning a QR code. No upload, no account, no size limit.</p>
      </section>
      <div className="ws">
        <div className={`drop${files.length ? ' compact' : ''}`} onClick={() => input.current.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); setFiles((f) => [...f, ...e.dataTransfer.files]) }}>
          <input ref={input} type="file" hidden multiple onChange={(e) => { setFiles((f) => [...f, ...e.target.files]); e.target.value = '' }} />
          <button type="button" className="btn-dark lg">{files.length ? '+ Add more files' : 'Select files'}</button>
          {!files.length && <p>any file type · any size</p>}
        </div>
        {files.length > 0 && (
          <>
            <ul className="files">
              {files.map((f, i) => (
                <li key={i}>
                  <span className="res-ext">{ext(f.name).toUpperCase() || 'FILE'}</span>
                  <span className="res-name">{f.name}<small>{fmtSize(f.size)}</small></span>
                  <button className="x" aria-label={`Remove ${f.name}`} onClick={() => setFiles((a) => a.filter((_, j) => j !== i))}>×</button>
                </li>
              ))}
            </ul>
            <div className="row"><button className="btn-dark lg go" onClick={() => setOpen(true)}>Show QR code →</button></div>
          </>
        )}
        <p className="hint center" style={{ marginTop: 18 }}>Receiving instead? <a className="btn-text" href="/receive" onClick={(e) => { e.preventDefault(); go('/receive') }}>Enter a code</a></p>
      </div>
      {open && <SendSheet files={files} onClose={() => setOpen(false)} />}
    </>
  )
}

export function ReceivePage({ code: initial }) {
  const [code, setCode] = useState(initial || '')
  const [state, setState] = useState({ status: initial ? 'connecting' : 'idle' })
  const stopRef = useRef(() => {})

  async function connect(c) {
    setState({ status: 'connecting' })
    try { stopRef.current = await receive(c.replace(/\s/g, ''), setState) } catch (e) { setState({ status: 'error', error: e.message }) }
  }
  useEffect(() => { if (initial) connect(initial); return () => stopRef.current() }, [initial])

  const files = state.files || []
  return (
    <>
      <section className="tool-head">
        <span className="badge" style={{ '--c': '#22a35a', width: 56, height: 56, fontSize: 16 }}>RCV</span>
        <h1>Receive Files</h1>
        <p>Files arrive straight from the other device — nothing is stored on any server.</p>
      </section>
      <div className="ws">
        {state.status === 'idle' || state.status === 'error' ? (
          <form className="code-form" onSubmit={(e) => { e.preventDefault(); if (code.trim()) connect(code) }}>
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD 1234" autoCapitalize="characters" autoComplete="off" aria-label="Transfer code" />
            <button className="btn-dark lg">Receive →</button>
            {state.status === 'error' && <p className="err">⚠ {state.error}</p>}
          </form>
        ) : state.status === 'done' ? (
          <div className="done">
            <div className="done-icon">✓</div>
            <h2>{files.length} file{files.length > 1 ? 's' : ''} received</h2>
            <div className="results">
              {files.map((f, i) => (
                <div className="res" key={i}>
                  <span className="res-ext">{ext(f.name).toUpperCase() || 'FILE'}</span>
                  <span className="res-name">{f.name}<small>{fmtSize(f.size)}</small></span>
                  <button className="btn-dark sm" onClick={() => download(f, f.name)}>Save</button>
                </div>
              ))}
            </div>
            {files.length > 1 && <div className="row"><button className="btn-dark" onClick={async () => download(await zipOutputs(files.map((f) => ({ name: f.name, blob: f }))), 'received-files.zip')}>Save all (.zip)</button></div>}
            <ToolPicker files={files} title="Or keep working with them" />
          </div>
        ) : (
          <div className="xfer">
            <div className="conv-pct">{Math.round((state.p || 0) * 100)}<small>%</small></div>
            <div className="conv-bar"><i style={{ transform: `scaleX(${state.p || 0})` }} /></div>
            <p>{state.status === 'connecting' ? 'Connecting to the other device…' : state.status === 'connected' ? 'Connected — waiting for files…' : `Receiving ${state.meta?.length || ''} file${state.meta?.length > 1 ? 's' : ''}…`}</p>
          </div>
        )}
      </div>
    </>
  )
}
