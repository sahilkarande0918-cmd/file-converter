// Device-to-device transfer over WebRTC (encrypted, peer-to-peer). The free PeerJS broker only
// introduces the two browsers; file bytes never touch a server (a TURN relay may forward the
// still-encrypted stream when both devices sit behind strict NATs).
const CHUNK = 64 * 1024 // safe max message size on every browser incl. Safari
const HIGH_WATER = 4 * 1024 * 1024
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // no look-alikes (0/o, 1/l/i)

export function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('')
}
const peerId = (code) => `fc-xfer-${code.toLowerCase()}`

async function makePeer(id) {
  const { Peer } = await import('peerjs')
  const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 })
  await new Promise((resolve, reject) => {
    peer.once('open', resolve)
    peer.once('error', (e) => reject(new Error(e.type === 'unavailable-id' ? 'That code is busy — try again.' : `Couldn't reach the connection service (${e.type || e.message}).`)))
    setTimeout(() => reject(new Error('Connection service timed out. Check your internet connection.')), 15000)
  })
  return peer
}

// Sender: waits for receivers and streams `files` to each one that connects.
export async function startSending(files, onState) {
  const code = newCode()
  const peer = await makePeer(peerId(code))
  const total = files.reduce((a, f) => a + f.size, 0)
  peer.on('connection', (conn) => {
    conn.on('open', async () => {
      try {
        onState({ status: 'sending', p: 0 })
        conn.send(JSON.stringify({ t: 'meta', files: files.map((f) => ({ name: f.name, size: f.size, type: f.type })) }))
        let sent = 0
        for (const f of files) {
          for (let off = 0; off < f.size; off += CHUNK) {
            while (conn.dataChannel?.bufferedAmount > HIGH_WATER) await wait(15)
            if (!conn.open) throw new Error('The other device disconnected.')
            const buf = await f.slice(off, off + CHUNK).arrayBuffer()
            conn.send(buf)
            sent += buf.byteLength
            onState({ status: 'sending', p: total ? sent / total : 1 })
          }
        }
        conn.send(JSON.stringify({ t: 'done' }))
        while (conn.dataChannel?.bufferedAmount > 0) await wait(50)
        onState({ status: 'sent' })
      } catch (e) { onState({ status: 'error', error: e.message }) }
    })
  })
  peer.on('error', (e) => onState({ status: 'error', error: e.message || String(e.type) }))
  return { code, url: `${location.origin}/r/${code}`, stop: () => peer.destroy() }
}

// Receiver: connects to a code and rebuilds the files as Blobs.
export async function receive(code, onState) {
  const peer = await makePeer()
  const conn = peer.connect(peerId(code.trim()), { serialization: 'raw', reliable: true })
  let meta = null, idx = 0, parts = [], got = 0, gotAll = 0, total = 0
  const out = []
  const flush = () => {
    while (meta && idx < meta.length && got >= meta[idx].size) {
      const m = meta[idx++]
      out.push(new File(parts, m.name, { type: m.type }))
      parts = []
      got = 0
    }
  }
  const opened = setTimeout(() => { if (!conn.open) onState({ status: 'error', error: 'Couldn’t connect. Make sure the sending page is still open and the code is right.' }) }, 20000)
  peer.on('error', (e) => onState({ status: 'error', error: e.type === 'peer-unavailable' ? 'No sender with that code. It may have closed the page.' : e.message }))
  conn.on('open', () => { clearTimeout(opened); onState({ status: 'connected' }) })
  conn.on('data', (d) => {
    if (typeof d === 'string') {
      const msg = JSON.parse(d)
      if (msg.t === 'meta') { meta = msg.files; total = meta.reduce((a, f) => a + f.size, 0); onState({ status: 'receiving', p: 0, meta }); flush() }
      if (msg.t === 'done') { flush(); onState({ status: 'done', files: out }); setTimeout(() => peer.destroy(), 1000) }
      return
    }
    const n = d.byteLength ?? d.size
    parts.push(d)
    got += n
    gotAll += n
    onState({ status: 'receiving', p: total ? gotAll / total : 1, meta })
    flush()
  })
  conn.on('close', () => { if (!meta || idx < meta.length) onState({ status: 'error', error: 'The sender disconnected before finishing.' }) })
  return () => peer.destroy()
}
