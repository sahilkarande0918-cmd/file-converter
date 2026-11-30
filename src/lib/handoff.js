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
