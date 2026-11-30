import { rename, ext, base, targetBytes, fitNote } from './util.js'

export const IMG_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' }
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }

export async function loadImage(file) {
  try { return await createImageBitmap(file) } catch {}
  if (/^hei[cf]$/.test(ext(file.name)) || /heic|heif/.test(file.type)) {
    // Safari decodes HEIC natively; everyone else gets a wasm decoder.
    const heic2any = (await import('heic2any')).default
    const out = await heic2any({ blob: file, toType: 'image/png' })
    return createImageBitmap(Array.isArray(out) ? out[0] : out)
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    throw new Error(`Can't read image "${file.name}" in this browser.`)
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}

export function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return [c, c.getContext('2d')]
}

export const toBlob = (c, type = 'image/png', q = 0.92) =>
  new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Image encode failed'))), type, q))

// Draws an image onto a canvas (white bg for formats without alpha) and encodes it.
export async function encode(img, format, quality = 0.92, w = img.width, h = img.height) {
  if (format === 'ico') { const s = Math.min(256, Math.max(w, h)); const k = s / Math.max(w, h); w = w * k; h = h * k }
  const [c, x] = canvas(w, h)
  if (format === 'jpg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height) }
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, c.width, c.height)
  if (format === 'bmp') return { blob: toBmp(c, x), ext: 'bmp' }
  if (format === 'ico') return { blob: toIco(await toBlob(c), c.width, c.height), ext: 'ico' }
  const blob = await toBlob(c, IMG_MIME[format] || 'image/png', quality)
  return { blob, ext: MIME_EXT[blob.type] || 'png' } // Safari can't encode webp → falls back to png
}

function toBmp(c, x) {
  const { width: w, height: h } = c
  const row = (w * 3 + 3) & ~3
  const buf = new ArrayBuffer(54 + row * h)
  const v = new DataView(buf)
  v.setUint16(0, 0x4d42, true); v.setUint32(2, buf.byteLength, true); v.setUint32(10, 54, true)
  v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true)
  const px = x.getImageData(0, 0, w, h).data
  const out = new Uint8Array(buf)
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const s = ((h - 1 - y) * w + i) * 4, d = 54 + y * row + i * 3
    out[d] = px[s + 2]; out[d + 1] = px[s + 1]; out[d + 2] = px[s]
  }
  return new Blob([buf], { type: 'image/bmp' })
}

// PNG-compressed ICO (supported by every OS since Windows Vista).
function toIco(png, w, h) {
  const head = new DataView(new ArrayBuffer(22))
  head.setUint16(2, 1, true); head.setUint16(4, 1, true)
  head.setUint8(6, w >= 256 ? 0 : w); head.setUint8(7, h >= 256 ? 0 : h)
  head.setUint16(10, 1, true); head.setUint16(12, 32, true); head.setUint32(14, png.size, true); head.setUint32(18, 22, true)
  return new Blob([head.buffer, png], { type: 'image/x-icon' })
}

export async function convertImages(files, { format = 'jpg', quality = 92 }, progress) {
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Converting ${f.name}`)
    const img = await loadImage(f)
    const { blob, ext: e } = await encode(img, format, quality / 100)
    out.push({ name: rename(f.name, e), blob })
  }
  return out
}

export const isImage = (f) => f.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'svg', 'tif', 'tiff', 'ico'].includes(ext(f.name))

const fit = (img, maxW, maxH) => { const k = Math.min(1, (maxW || Infinity) / img.width, (maxH || Infinity) / img.height); return [img.width * k, img.height * k] }
const keepExt = (f) => { const e = ext(f.name); return ['png', 'webp', 'jpg', 'jpeg'].includes(e) ? (e === 'jpeg' ? 'jpg' : e) : 'jpg' }

export async function resizeImages(files, { mode, percent, width, height }, progress) {
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Resizing ${f.name}`)
    const img = await loadImage(f)
    const [w, h] = mode === 'percent' ? [img.width * percent / 100, img.height * percent / 100] : fit(img, width, height)
    const { blob, ext: e } = await encode(img, keepExt(f), 0.92, w, h)
    out.push({ name: rename(f.name, e).replace(/(\.\w+)$/,`_${Math.round(w)}x${Math.round(h)}$1`), blob })
  }
  return out
}

const ILEVEL = { low: { q: 0.82, max: 4000, colors: 0 }, recommended: { q: 0.7, max: 2560, colors: 256 }, extreme: { q: 0.5, max: 1600, colors: 96 } }

async function pngQuant(img, w, h, colors) {
  const [c, x] = canvas(w, h)
  x.drawImage(img, 0, 0, c.width, c.height)
  const UPNG = (await import('upng-js')).default
  return new Blob([UPNG.encode([x.getImageData(0, 0, c.width, c.height).data.buffer], c.width, c.height, colors)], { type: 'image/png' })
}

// Largest scale, then highest quality, that fits the byte budget.
async function fitToTarget(img, e, target) {
  let best = null
  const keep = (b) => { if (!best || b.size < best.size) best = b; return b }
  for (const s of [1, 0.85, 0.7, 0.55, 0.4, 0.3, 0.2, 0.12]) {
    const w = img.width * s, h = img.height * s
    if (e === 'png') {
      for (const colors of [256, 64, 16]) if (keep(await pngQuant(img, w, h, colors)).size <= target) return { blob: best, hit: true }
      continue
    }
    if (keep((await encode(img, e, 0.3, w, h)).blob).size > target) continue // even lowest quality too big → shrink
    let lo = 0.3, hi = 0.95, found = best
    for (let k = 0; k < 5; k++) {
      const q = (lo + hi) / 2
      const b = (await encode(img, e, q, w, h)).blob
      if (b.size <= target) { found = b; lo = q } else hi = q
    }
    return { blob: found, hit: true }
  }
  return { blob: best, hit: false }
}

export async function compressImages(files, opts, progress) {
  const L = ILEVEL[opts.level] || ILEVEL.recommended
  const target = targetBytes(opts)
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Compressing ${f.name}`)
    const e = keepExt(f)
    const name = (b) => `${base(f.name)}_compressed.${e === 'png' ? 'png' : (MIME_EXT[b.type] || e)}`
    if (target && f.size <= target) { out.push({ name: f.name, blob: f, note: 'Already under the target size' }); continue }
    const img = await loadImage(f)
    if (target) {
      const { blob, hit } = await fitToTarget(img, e, target)
      out.push({ name: name(blob), blob, note: fitNote(hit, target) })
      continue
    }
    const [w, h] = fit(img, L.max, L.max)
    const blob = e === 'png' ? await pngQuant(img, w, h, L.colors) : (await encode(img, e, L.q, w, h)).blob
    out.push({ name: name(blob), blob: blob.size < f.size ? blob : f })
  }
  return out
}
