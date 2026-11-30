// Hands files from one screen to a tool's workspace (share target, "pick a tool", send/receive).
let pending = null
export const setPending = (files) => { pending = files }
export const takePending = () => { const f = pending; pending = null; return f }

// Does a tool's `accept` string allow this file?
export function accepts(tool, file) {
  if (!tool.accept) return true
  const name = file.name.toLowerCase()
  const type = (file.type || '').toLowerCase()
  return tool.accept.split(',').map((s) => s.trim().toLowerCase()).some((a) =>
    a.startsWith('.') ? name.endsWith(a) : a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : type === a)
}

// Files the service worker stored from the OS share sheet.
export async function readShared() {
  if (!('caches' in window)) return []
  const cache = await caches.open('shared-files')
  const keys = await cache.keys()
  const files = await Promise.all(keys.map(async (k) => {
    const r = await cache.match(k)
    return new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || 'shared'), { type: r.headers.get('content-type') || '' })
  }))
  await Promise.all(keys.map((k) => cache.delete(k)))
  return files
}
