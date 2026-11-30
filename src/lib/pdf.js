import { PDFDocument, PDFName, PDFRawStream, PDFArray, PDFDict, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib'
import { base, blobOf, parseRanges, rename, targetBytes, fitNote } from './util.js'
import { loadImage, canvas, toBlob } from './image.js'
import { openJs, renderPage } from './pdfjs.js'

export async function open(file, opts = {}) {
  try {
    return await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false, ...opts })
  } catch (e) {
    if (/encrypt|password/i.test(e.message)) throw new Error(opts.password ? 'Wrong password for this PDF.' : `"${file.name}" is password-protected. Use Unlock PDF first.`)
    throw new Error(`"${file.name}" isn't a readable PDF. Try Repair PDF.`)
  }
}

export const save = async (doc, name) => ({ name, blob: blobOf(await doc.save({ useObjectStreams: true }), 'pdf') })

async function pick(src, indices, rot = []) {
  const d = await PDFDocument.create()
  const pages = await d.copyPages(src, indices)
  pages.forEach((p, i) => {
    if (rot[i]) p.setRotation(degrees((p.getRotation().angle + rot[i]) % 360))
    d.addPage(p)
  })
  return d
}

const label = (g) => (g.length > 1 ? `${g[0] + 1}-${g.at(-1) + 1}` : `${g[0] + 1}`)

export async function merge(files, _, progress) {
  const doc = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Adding ${f.name}`)
    const src = await open(f)
    for (const p of await doc.copyPages(src, src.getPageIndices())) doc.addPage(p)
  }
  progress(0.95, 'Saving…')
  return [await save(doc, 'merged.pdf')]
}

export async function split([f], { mode, ranges, every, single }, progress) {
  const src = await open(f)
  const n = src.getPageCount()
  let groups
  if (mode === 'all') groups = src.getPageIndices().map((i) => [i])
  else if (mode === 'every') groups = Array.from({ length: Math.ceil(n / every) }, (_, k) => src.getPageIndices().slice(k * every, k * every + every))
  else groups = parseRanges(ranges, n)
  if (mode === 'ranges' && single) groups = [groups.flat()]
  const out = []
  for (const [i, g] of groups.entries()) {
    progress(i / groups.length, `Creating part ${i + 1} of ${groups.length}`)
    out.push(await save(await pick(src, g), `${base(f.name)}_p${label(g)}.pdf`))
  }
  return out
}

export async function removePages([f], { ranges }) {
  const src = await open(f)
  const drop = new Set(parseRanges(ranges, src.getPageCount()).flat())
  const keep = src.getPageIndices().filter((i) => !drop.has(i))
  if (!keep.length) throw new Error("You can't remove every page.")
  return [await save(await pick(src, keep), `${base(f.name)}_edited.pdf`)]
}

export async function rotate(files, { angle, ranges }, progress) {
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Rotating ${f.name}`)
    const doc = await open(f)
    const only = ranges?.trim() ? new Set(parseRanges(ranges, doc.getPageCount()).flat()) : null
    doc.getPages().forEach((p, j) => (!only || only.has(j)) && p.setRotation(degrees((p.getRotation().angle + +angle) % 360)))
    out.push(await save(doc, `${base(f.name)}_rotated.pdf`))
  }
  return out
}

export async function organize([f], { order }) {
  if (!order?.length) throw new Error('No pages left — keep at least one page.')
  const src = await open(f)
  return [await save(await pick(src, order.map((o) => o.i), order.map((o) => o.rot)), `${base(f.name)}_organized.pdf`)]
}

const POS = {
  'bottom-center': (w, tw) => [(w - tw) / 2, 'b'], 'bottom-right': (w, tw, m) => [w - tw - m, 'b'], 'bottom-left': (w, tw, m) => [m, 'b'],
  'top-center': (w, tw) => [(w - tw) / 2, 't'], 'top-right': (w, tw, m) => [w - tw - m, 't'], 'top-left': (w, tw, m) => [m, 't'],
}

// ponytail: numbers are placed in the page's unrotated space; pages with /Rotate get them on the rotated edge.
export async function pageNumbers(files, { position, start, format, size }, progress) {
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Numbering ${f.name}`)
    const doc = await open(f)
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const pages = doc.getPages()
    pages.forEach((p, j) => {
      const box = p.getCropBox()
      const text = format.replace('{n}', start + j).replace('{total}', pages.length + start - 1)
      const tw = font.widthOfTextAtSize(text, size)
      const m = 28
      const [x, v] = POS[position](box.width, tw, m)
      p.drawText(text, { x: box.x + x, y: box.y + (v === 'b' ? m - size / 2 : box.height - m - size / 2), size, font, color: rgb(0.15, 0.15, 0.15) })
    })
    out.push(await save(doc, `${base(f.name)}_numbered.pdf`))
  }
  return out
}

const hex = (h) => rgb(...[1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255))

export async function watermark(files, { text, size, opacity, angle, color, layout }, progress) {
  if (!text?.trim()) throw new Error('Enter watermark text.')
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Stamping ${f.name}`)
    const doc = await open(f)
    const font = await doc.embedFont(StandardFonts.HelveticaBold)
    const tw = font.widthOfTextAtSize(text, size)
    const rad = (angle * Math.PI) / 180
    const stamp = (p, cx, cy) =>
      p.drawText(text, { x: cx - (tw / 2) * Math.cos(rad) + (size / 3) * Math.sin(rad), y: cy - (tw / 2) * Math.sin(rad) - (size / 3) * Math.cos(rad), size, font, color: hex(color), opacity: opacity / 100, rotate: degrees(angle) })
    for (const p of doc.getPages()) {
      const b = p.getCropBox()
      if (layout === 'tile') {
        const sx = tw * 0.9 + 80, sy = size * 4
        for (let y = b.y + sy / 2; y < b.y + b.height + sy; y += sy) for (let x = b.x; x < b.x + b.width + sx; x += sx) stamp(p, x + ((y / sy) % 2) * (sx / 2), y)
      } else stamp(p, b.x + b.width / 2, b.y + b.height / 2)
    }
    out.push(await save(doc, `${base(f.name)}_watermarked.pdf`))
  }
  return out
}

export async function protect(files, { password, confirm, allowPrint, allowCopy }) {
  if (!password) throw new Error('Choose a password.')
  if (password !== confirm) throw new Error("Passwords don't match.")
  const out = []
  for (const f of files) {
    const doc = await open(f)
    doc.encrypt({
      userPassword: password, ownerPassword: password,
      permissions: { printing: allowPrint ? 'highResolution' : false, copying: !!allowCopy, modifying: false, annotating: false, fillingForms: true, contentAccessibility: true, documentAssembly: false },
    })
    out.push({ name: `${base(f.name)}_protected.pdf`, blob: blobOf(await doc.save(), 'pdf') })
  }
  return out
}

export async function unlock(files, { password }) {
  const out = []
  for (const f of files) {
    const src = await open(f, { password: password || '' })
    // Saving the decrypted doc in place leaves encryption remnants; copying pages into a fresh doc doesn't.
    out.push(await save(await pick(src, src.getPageIndices()), `${base(f.name)}_unlocked.pdf`))
  }
  return out
}

export async function crop(files, { top, right, bottom, left, ranges }) {
  const mm = 72 / 25.4
  const out = []
  for (const f of files) {
    const doc = await open(f)
    const only = ranges?.trim() ? new Set(parseRanges(ranges, doc.getPageCount()).flat()) : null
    doc.getPages().forEach((p, j) => {
      if (only && !only.has(j)) return
      const b = p.getCropBox()
      const w = b.width - (left + right) * mm, h = b.height - (top + bottom) * mm
      if (w < 10 || h < 10) throw new Error('Margins are larger than the page.')
      p.setCropBox(b.x + left * mm, b.y + bottom * mm, w, h)
      p.setMediaBox(b.x + left * mm, b.y + bottom * mm, w, h)
    })
    out.push(await save(doc, `${base(f.name)}_cropped.pdf`))
  }
  return out
}

// Rasterize pages via pdf.js (very tolerant parser) into a fresh PDF.
export async function rasterize(file, { scale = 2, quality = 0.85, password, progress = () => {} } = {}) {
  const js = await openJs(file, password)
  const doc = await PDFDocument.create()
  for (let i = 0; i < js.numPages; i++) {
    progress(i / js.numPages, `Page ${i + 1} of ${js.numPages}`)
    const c = await renderPage(js, i, scale)
    const img = await doc.embedJpg(await (await toBlob(c, 'image/jpeg', quality)).arrayBuffer())
    const page = doc.addPage([c.width / scale, c.height / scale])
    page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
    c.width = 0
  }
  return doc
}

export async function repair(files, _, progress) {
  const out = []
  for (const f of files) {
    let doc
    try {
      doc = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false })
      if (!doc.getPageCount()) throw new Error('no pages')
      progress(0.6, 'Rebuilt document structure')
    } catch {
      progress(0.1, 'Deep repair: rebuilding every page…')
      doc = await rasterize(f, { progress: (p, l) => progress(0.1 + p * 0.85, l) })
    }
    out.push(await save(doc, `${base(f.name)}_repaired.pdf`))
  }
  return out
}

// ---------- compression: recompress embedded images, keep text & vectors ----------
const N = (s) => PDFName.of(s)
const LEVELS = { low: { max: 2400, q: 0.8, flate: false }, recommended: { max: 1600, q: 0.62, flate: true }, extreme: { max: 1100, q: 0.42, flate: true } }

function channels(doc, cs) {
  if (cs === N('DeviceRGB')) return 3
  if (cs === N('DeviceGray')) return 1
  const arr = cs instanceof PDFArray ? cs : null
  if (arr && arr.get(0) === N('ICCBased')) {
    const icc = doc.context.lookup(arr.get(1))
    const n = icc?.dict?.get(N('N'))?.asNumber?.()
    return n === 3 || n === 1 ? n : 0
  }
  return 0
}

async function recompressImage(doc, ref, obj, lvl, inflate) {
  const d = obj.dict
  if (d.get(N('Subtype')) !== N('Image') || d.get(N('Decode')) || d.get(N('ImageMask'))) return
  const filter = d.get(N('Filter'))
  const w = d.get(N('Width'))?.asNumber(), h = d.get(N('Height'))?.asNumber()
  if (!w || !h || obj.contents.length < 20_000) return
  const cs = doc.context.lookup(d.get(N('ColorSpace')))
  const ch = channels(doc, cs)
  let src
  if (filter === N('DCTDecode')) {
    if (!ch) return // CMYK/Lab JPEGs decode unreliably in browsers
    src = await createImageBitmap(new Blob([obj.contents], { type: 'image/jpeg' }))
  } else if (filter === N('FlateDecode') && lvl.flate && ch && d.get(N('BitsPerComponent'))?.asNumber() === 8 && !d.get(N('DecodeParms'))) {
    const raw = inflate(obj.contents)
    if (raw.length < w * h * ch) return
    const px = new ImageData(w, h)
    for (let i = 0, j = 0; i < w * h; i++, j += ch) {
      px.data[i * 4] = raw[j]; px.data[i * 4 + 1] = raw[j + (ch === 3 ? 1 : 0)]; px.data[i * 4 + 2] = raw[j + (ch === 3 ? 2 : 0)]; px.data[i * 4 + 3] = 255
    }
    src = await createImageBitmap(px)
  } else return
  const k = Math.min(1, lvl.max / Math.max(w, h))
  const [c, x] = canvas(w * k, h * k)
  x.drawImage(src, 0, 0, c.width, c.height)
  src.close?.()
  const jpg = new Uint8Array(await (await toBlob(c, 'image/jpeg', lvl.q)).arrayBuffer())
  if (jpg.length >= obj.contents.length * 0.9) return
  const dict = { Type: 'XObject', Subtype: 'Image', Width: c.width, Height: c.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }
  const stream = doc.context.stream(jpg, dict)
  const smask = d.get(N('SMask'))
  if (smask) stream.dict.set(N('SMask'), smask)
  doc.context.assign(ref, stream)
}

async function compressOne(f, level, progress) {
  const lvl = LEVELS[level]
  const { unzlibSync } = await import('fflate')
  const doc = await open(f)
  const objs = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict instanceof PDFDict)
  for (const [i, [ref, obj]] of objs.entries()) {
    if (i % 5 === 0) progress(i / objs.length, `Optimizing ${f.name} · ${Math.round((i / objs.length) * 100)}%`)
    try { await recompressImage(doc, ref, obj, lvl, unzlibSync) } catch { /* leave image untouched */ }
  }
  doc.setProducer('File-Converter')
  return blobOf(await doc.save({ useObjectStreams: true }), 'pdf')
}

export async function compress(files, opts, progress) {
  const target = targetBytes(opts)
  const out = []
  for (const [fi, f] of files.entries()) {
    const name = `${base(f.name)}_compressed.pdf`
    const p = (x, l) => progress((fi + x) / files.length, l)
    if (target && f.size <= target) { out.push({ name: f.name, blob: f, note: 'Already under the target size' }); continue }
    if (!target) {
      const blob = await compressOne(f, opts.level || 'recommended', p)
      out.push({ name, blob: blob.size < f.size ? blob : f })
      continue
    }
    // Keep text selectable as long as possible; flatten pages to images only as a last resort.
    let best = f, note = 'Smallest possible — still above the target'
    const steps = [['low'], ['recommended'], ['extreme'], [1.4, 0.6], [1.1, 0.5], [0.85, 0.42], [0.65, 0.35]]
    for (const [k, step] of steps.entries()) {
      const sp = (x, l) => p((k + x) / steps.length, l)
      const blob = step.length === 1
        ? await compressOne(f, step[0], sp)
        : blobOf(await (await rasterize(f, { scale: step[0], quality: step[1], progress: (x) => sp(x, 'Flattening pages to fit the target…') })).save({ useObjectStreams: true }), 'pdf')
      if (blob.size < best.size) best = blob
      if (blob.size <= target) {
        note = fitNote(true, target) + (step.length > 1 ? ' (pages flattened to images)' : '')
        break
      }
    }
    out.push({ name, blob: best, note })
  }
  return out
}

// ---------- PDF ⇄ images ----------
export async function toImages(files, { format, dpi }, progress) {
  const out = []
  for (const f of files) {
    const js = await openJs(f)
    for (let i = 0; i < js.numPages; i++) {
      progress(i / js.numPages, `Rendering page ${i + 1} of ${js.numPages}`)
      const c = await renderPage(js, i, dpi / 72)
      out.push({ name: `${base(f.name)}_page${String(i + 1).padStart(String(js.numPages).length, '0')}.${format}`, blob: await toBlob(c, format === 'png' ? 'image/png' : 'image/jpeg', 0.9) })
      c.width = 0
    }
  }
  return out
}

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] }

function enhance(c, x) {
  const d = x.getImageData(0, 0, c.width, c.height)
  const p = d.data
  for (let i = 0; i < p.length; i += 4) {
    const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]
    const v = Math.max(0, Math.min(255, (l - 128) * 1.6 + 150))
    p[i] = p[i + 1] = p[i + 2] = v
  }
  x.putImageData(d, 0, 0)
}

export async function imagesToPdf(files, { size = 'fit', orientation = 'auto', margin = 0, scan = false }, progress) {
  const doc = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Adding ${f.name}`)
    const img = await loadImage(f)
    const k = Math.min(1, 3000 / Math.max(img.width, img.height))
    const [c, x] = canvas(img.width * k, img.height * k)
    x.fillStyle = '#fff'
    x.fillRect(0, 0, c.width, c.height)
    x.drawImage(img, 0, 0, c.width, c.height)
    if (scan) enhance(c, x)
    const emb = await doc.embedJpg(await (await toBlob(c, 'image/jpeg', scan ? 0.8 : 0.92)).arrayBuffer())
    let [pw, ph] = size === 'fit' ? [img.width * 0.75, img.height * 0.75] : SIZES[size]
    const land = orientation === 'landscape' || (orientation === 'auto' && img.width > img.height)
    if (size !== 'fit' && land !== pw > ph) [pw, ph] = [ph, pw]
    const m = size === 'fit' ? 0 : margin
    const s = Math.min((pw - 2 * m) / emb.width, (ph - 2 * m) / emb.height)
    const page = doc.addPage([pw, ph])
    page.drawImage(emb, { x: (pw - emb.width * s) / 2, y: (ph - emb.height * s) / 2, width: emb.width * s, height: emb.height * s })
  }
  const name = files.length === 1 ? rename(files[0].name, 'pdf') : scan ? 'scan.pdf' : 'images.pdf'
  return [await save(doc, name)]
}

// ---------- visual editor output (Edit / Sign) ----------
const dataBytes = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer())
const FILLS = { '#ffffff': [rgb(1, 1, 1), 1], 'rgba(255,230,0,.45)': [rgb(1, 0.9, 0), 0.45], '#000000': [rgb(0, 0, 0), 1] }

async function textAsPng(text, size, color) {
  const [c, x] = canvas(10, 10)
  x.font = `${size * 4}px sans-serif`
  c.width = Math.ceil(x.measureText(text).width) + 8
  c.height = Math.ceil(size * 5)
  x.font = `${size * 4}px sans-serif`
  x.fillStyle = color
  x.textBaseline = 'top'
  x.fillText(text, 4, size * 0.4)
  return { bytes: new Uint8Array(await (await toBlob(c)).arrayBuffer()), w: c.width / 4, h: c.height / 4 }
}

// ponytail: coordinates assume unrotated pages (the common case).
export async function applyEdits([f], { items = [] }, progress) {
  const live = items.filter((it) => it.type !== 'text' || it.text.trim())
  if (!live.length) throw new Error('Add something to the document first.')
  const doc = await open(f)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = doc.getPages()
  const imgs = {}
  for (const [i, it] of live.entries()) {
    progress(i / live.length, 'Applying changes…')
    const p = pages[it.page]
    const b = p.getCropBox()
    const X = b.x + it.x * b.width
    const top = b.y + b.height - it.y * b.height
    if (it.type === 'text') {
      // Helvetica only covers Latin-1; other scripts (Hindi, Arabic, CJK, emoji) are drawn as an image.
      if (/^[\x20-\x7E\u00A0-\u00FF]*$/.test(it.text)) {
        p.drawText(it.text, { x: X, y: top - it.size * 0.82, size: it.size, font, color: hex(it.color) })
      } else {
        const t = await textAsPng(it.text, it.size, it.color)
        p.drawImage(await doc.embedPng(t.bytes), { x: X, y: top - t.h, width: t.w, height: t.h })
      }
    } else if (it.type === 'rect') {
      const [color, opacity] = FILLS[it.fill] || [null, 1]
      p.drawRectangle({ x: X, y: top - it.h * b.height, width: it.w * b.width, height: it.h * b.height, color: color || undefined, opacity, borderColor: it.border ? hex(it.border) : undefined, borderWidth: it.border ? 2 : 0 })
    } else if (it.type === 'image') {
      imgs[it.url] ||= await doc.embedPng(await dataBytes(it.url))
      p.drawImage(imgs[it.url], { x: X, y: top - it.h * b.height, width: it.w * b.width, height: it.h * b.height })
    }
  }
  return [await save(doc, `${base(f.name)}_${live.some((i) => i.type === 'image') ? 'signed' : 'edited'}.pdf`)]
}

// True redaction: affected pages are re-rendered as images with the boxes burned in,
// so the hidden text/vectors no longer exist in the file.
export async function redact([f], { items = [] }, progress) {
  const boxes = items.filter((it) => it.type === 'rect')
  if (!boxes.length) throw new Error('Draw at least one area to redact.')
  const src = await open(f)
  const js = await openJs(f)
  const doc = await PDFDocument.create()
  const hit = new Set(boxes.map((b) => b.page))
  for (let i = 0; i < src.getPageCount(); i++) {
    progress(i / src.getPageCount(), `Page ${i + 1}`)
    if (!hit.has(i)) { const [p] = await doc.copyPages(src, [i]); doc.addPage(p); continue }
    const c = await renderPage(js, i, 2.5)
    const x = c.getContext('2d')
    x.fillStyle = '#000'
    for (const bx of boxes.filter((b) => b.page === i)) x.fillRect(bx.x * c.width, bx.y * c.height, bx.w * c.width, bx.h * c.height)
    const img = await doc.embedJpg(await (await toBlob(c, 'image/jpeg', 0.9)).arrayBuffer())
    const vp = (await js.getPage(i + 1)).getViewport({ scale: 1 })
    const p = doc.addPage([vp.width, vp.height])
    p.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height })
    c.width = 0
  }
  return [await save(doc, `${base(f.name)}_redacted.pdf`)]
}
