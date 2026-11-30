import { canvas } from './image.js'

// Legacy build = polyfilled for older iOS/Android browsers.
let lib
export async function pdfjs() {
  if (!lib) {
    lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
    lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
  }
  return lib
}

export async function openJs(file, password) {
  const { getDocument } = await pdfjs()
  try {
    return await getDocument({ data: new Uint8Array(await file.arrayBuffer()), password, isEvalSupported: false }).promise
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error(password ? 'Wrong password.' : `"${file.name}" is password-protected. Unlock it first.`)
    throw new Error(`Couldn't read "${file.name}" as a PDF.`)
  }
}

const MAX_PIXELS = 16e6 // iOS Safari canvas limit is ~16.7M px

export async function renderPage(doc, index, scale = 1.5) {
  const page = await doc.getPage(index + 1)
  let vp = page.getViewport({ scale })
  if (vp.width * vp.height > MAX_PIXELS) vp = page.getViewport({ scale: scale * Math.sqrt(MAX_PIXELS / (vp.width * vp.height)) })
  const [c, x] = canvas(vp.width, vp.height)
  x.fillStyle = '#fff'
  x.fillRect(0, 0, c.width, c.height)
  await page.render({ canvasContext: x, viewport: vp }).promise
  page.cleanup()
  return c
}

// Text items with positions, grouped into lines — used by PDF→Word/Excel/compare/OCR fallback.
export async function pageLines(doc, index) {
  const page = await doc.getPage(index + 1)
  const vp = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  const rows = []
  for (const it of items) {
    if (!it.str?.trim()) continue
    const [, , , d, x, y] = it.transform
    const top = vp.height - y
    const size = Math.abs(d) || 10
    let row = rows.find((r) => Math.abs(r.top - top) < size * 0.5)
    if (!row) rows.push((row = { top, size, items: [] }))
    row.items.push({ x, w: it.width, str: it.str, size, bold: /bold/i.test(it.fontName) })
  }
  rows.sort((a, b) => a.top - b.top)
  for (const r of rows) r.items.sort((a, b) => a.x - b.x)
  return { rows, width: vp.width, height: vp.height }
}
