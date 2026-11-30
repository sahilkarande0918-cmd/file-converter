export const ext = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '')
export const base = (name) => (name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : name)
export const rename = (name, newExt) => `${base(name)}.${newExt}`

export function fmtSize(n) {
  if (n < 1024) return `${n} B`
  const u = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  do { n /= 1024; i++ } while (n >= 1024 && i < u.length - 1)
  return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`
}

export const MIME = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon', svg: 'image/svg+xml',
  txt: 'text/plain', html: 'text/html', csv: 'text/csv', json: 'application/json', md: 'text/markdown',
  zip: 'application/zip', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
  flac: 'audio/flac', opus: 'audio/opus',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export const blobOf = (data, e) => new Blob([data], { type: MIME[e] || 'application/octet-stream' })

export function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

// Bundle many outputs into one zip without recompressing already-compressed media.
export async function zipOutputs(outputs, onProgress) {
  const { zipSync } = await import('fflate')
  const entries = {}
  const used = new Set()
  for (const [i, o] of outputs.entries()) {
    let n = o.name, k = 1
    while (used.has(n)) n = `${base(o.name)} (${k++}).${ext(o.name)}`
    used.add(n)
    entries[n] = [new Uint8Array(await o.blob.arrayBuffer()), { level: 0 }]
    onProgress?.((i + 1) / outputs.length)
  }
  return new Blob([zipSync(entries)], { type: 'application/zip' })
}

// "1-3, 5, 8-" → [[0,1,2],[4],[7..total-1]] (0-based page index groups)
export function parseRanges(str, total) {
  const groups = []
  for (const part of String(str ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*-\s*(\d*)$/)
    const [a, b] = m ? [+(m[1] || 1), +(m[2] || total)] : /^\d+$/.test(part) ? [+part, +part] : [NaN, NaN]
    if (Number.isNaN(a)) throw new Error(`"${part}" isn't a page range. Use e.g. 1-3, 5`)
    if (a < 1 || b > total || a > b) throw new Error(`Range "${part}" is outside pages 1–${total}`)
    groups.push(Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i))
  }
  if (!groups.length) throw new Error('Enter page ranges, e.g. 1-3, 5')
  return groups
}

// "Target size" option → byte budget (MB = 10^6, with a 3% safety margin), or 0 for none.
export function targetBytes(o = {}) {
  const mb = o.target === 'custom' ? +o.customMB : +o.target
  return mb > 0 ? Math.floor(mb * 1e6 * 0.97) : 0
}

export function fitNote(hit, target) {
  const mb = target / 0.97 / 1e6
  const label = mb >= 1 ? `${Math.round(mb)} MB` : `${Math.round(mb * 1000)} KB`
  return hit ? `Fits the ${label} target ✓` : 'Smallest possible — still above the target'
}
