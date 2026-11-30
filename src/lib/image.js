import { rename, ext } from './util.js'

export const IMG_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' }
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }

export async function loadImage(file) {
  try { return await createImageBitmap(file) } catch {}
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
  const [c, x] = canvas(w, h)
  if (format === 'jpg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height) }
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, c.width, c.height)
  const blob = await toBlob(c, IMG_MIME[format] || 'image/png', quality)
  return { blob, ext: MIME_EXT[blob.type] || 'png' } // Safari can't encode webp → falls back to png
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
