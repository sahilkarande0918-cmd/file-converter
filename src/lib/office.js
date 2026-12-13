import { PDFDocument } from '@cantoo/pdf-lib'
import { base, blobOf, ext } from './util.js'
import { openJs, renderPage, pageLines } from './pdfjs.js'
import { toBlob, canvas, loadImage } from './image.js'

// ---------- helpers ----------
function host(width) {
  const d = document.createElement('div')
  d.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;background:#fff;color:#000;z-index:-1`
  document.body.appendChild(d)
  return d
}

async function snap(el, scale = 2) {
  const h2c = (await import('html2canvas')).default
  return h2c(el, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false })
}

// Canvases → PDF; each canvas becomes a page of `pxToPt`-scaled size.
async function canvasesToPdf(canvases, ptPerPx) {
  const doc = await PDFDocument.create()
  for (const c of canvases) {
    const img = await doc.embedJpg(await (await toBlob(c, 'image/jpeg', 0.9)).arrayBuffer())
    const p = doc.addPage([c.width * ptPerPx, c.height * ptPerPx])
    p.drawImage(img, { x: 0, y: 0, width: p.getWidth(), height: p.getHeight() })
  }
  return doc.save({ useObjectStreams: true })
}

// Slice one tall canvas into A4-proportioned pages.
function paginate(c, ratio = 1.4142) {
  const ph = Math.round(c.width * ratio)
  const pages = []
  for (let y = 0; y < c.height; y += ph) {
    const [p, x] = canvas(c.width, ph)
    x.fillStyle = '#fff'
    x.fillRect(0, 0, p.width, p.height)
    x.drawImage(c, 0, y, c.width, Math.min(ph, c.height - y), 0, 0, c.width, Math.min(ph, c.height - y))
    pages.push(p)
  }
  return pages
}

export function rowText(row) {
  let s = '', end = null
  for (const it of row.items) {
    if (end !== null && it.x - end > it.size * 0.1 && !s.endsWith(' ') && !it.str.startsWith(' ')) s += ' ' // a space is ~0.25em; 0.1em tolerates tight fonts
    s += it.str
    end = it.x + it.w
  }
  return s.trim()
}

// ponytail: cells split on wide horizontal gaps per row; no cross-row column clustering.
export function rowCells(row) {
  const cells = []
  let cur = null, end = null
  for (const it of row.items) {
    if (cur === null || it.x - end > it.size * 1.2) cells.push((cur = { s: it.str }))
    else cur.s += (it.x - end > it.size * 0.1 ? ' ' : '') + it.str
    end = it.x + it.w
  }
  return cells.map(({ s }) => {
    const t = s.trim()
    const n = t.replace(/[,\s]/g, '')
    return /^-?\d+(\.\d+)?$/.test(n) && n.length < 16 ? +n : t
  })
}

const jpegBytes = async (c, q = 0.85) => new Uint8Array(await (await toBlob(c, 'image/jpeg', q)).arrayBuffer())
const dataUrl = (c, q = 0.85) => c.toDataURL('image/jpeg', q)

// ---------- PDF → Office ----------
export async function pdfToWord([f], { mode }, progress) {
  const { Document, Packer, Paragraph, TextRun, ImageRun, PageBreak } = await import('docx')
  const js = await openJs(f)
  const children = []
  for (let i = 0; i < js.numPages; i++) {
    progress(i / js.numPages, `Reading page ${i + 1} of ${js.numPages}`)
    const { rows, width, height } = await pageLines(js, i)
    if (mode === 'layout' || !rows.length) {
      const c = await renderPage(js, i, 2)
      const w = 600, h = Math.round((w * height) / width)
      children.push(new Paragraph({ children: [new ImageRun({ type: 'jpg', data: await jpegBytes(c), transformation: { width: w, height: h } })] }))
      c.width = 0
    } else {
      let prevBottom = null
      for (const r of rows) {
        const gap = prevBottom === null ? 0 : r.top - prevBottom
        children.push(new Paragraph({
          spacing: { before: Math.max(0, Math.min(600, Math.round(gap * 10))), after: 0 },
          children: [new TextRun({ text: rowText(r), size: Math.round(Math.min(72, Math.max(7, r.size)) * 2), bold: r.items.every((it) => it.bold) })],
        }))
        prevBottom = r.top + r.size * 0.3
      }
    }
    if (i < js.numPages - 1) children.push(new Paragraph({ children: [new PageBreak()] }))
  }
  progress(0.96, 'Building .docx…')
  const blob = await Packer.toBlob(new Document({ sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children }] }))
  return [{ name: `${base(f.name)}.docx`, blob }]
}

export async function pdfToPpt([f], _, progress) {
  const PptxGenJS = (await import('pptxgenjs')).default
  const js = await openJs(f)
  const pptx = new PptxGenJS()
  const first = (await js.getPage(1)).getViewport({ scale: 1 })
  const W = 10, H = (10 * first.height) / first.width
  pptx.defineLayout({ name: 'PDF', width: W, height: H })
  pptx.layout = 'PDF'
  for (let i = 0; i < js.numPages; i++) {
    progress(i / js.numPages, `Converting slide ${i + 1} of ${js.numPages}`)
    const c = await renderPage(js, i, 2)
    const slide = pptx.addSlide()
    slide.addImage({ data: dataUrl(c, 0.88), x: 0, y: 0, w: W, h: H })
    const { rows } = await pageLines(js, i)
    if (rows.length) slide.addNotes(rows.map(rowText).join('\n'))
    c.width = 0
  }
  progress(0.96, 'Building .pptx…')
  return [{ name: `${base(f.name)}.pptx`, blob: await pptx.write({ outputType: 'blob' }) }]
}

export async function pdfToExcel([f], { layout }, progress) {
  const XLSX = await import('xlsx')
  const js = await openJs(f)
  const wb = XLSX.utils.book_new()
  const all = []
  for (let i = 0; i < js.numPages; i++) {
    progress(i / js.numPages, `Extracting tables from page ${i + 1}`)
    const { rows } = await pageLines(js, i)
    const aoa = rows.map(rowCells)
    if (layout === 'one') all.push(...aoa, [])
    else XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa.length ? aoa : [['(no text on this page)']]), `Page ${i + 1}`)
  }
  if (layout === 'one') XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(all), 'PDF')
  return [{ name: `${base(f.name)}.xlsx`, blob: blobOf(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'xlsx') }]
}

export async function pdfToText([f], _, progress) {
  const js = await openJs(f)
  const out = []
  for (let i = 0; i < js.numPages; i++) {
    progress(i / js.numPages, `Reading page ${i + 1}`)
    out.push((await pageLines(js, i)).rows.map(rowText).join('\n'))
  }
  return [{ name: `${base(f.name)}.txt`, blob: blobOf(out.join('\n\n\f'), 'txt') }]
}

// ---------- Office → PDF (rendered in the browser, then rasterized) ----------
export async function wordToPdf(files, _, progress) {
  const { renderAsync } = await import('docx-preview')
  const out = []
  for (const f of files) {
    if (ext(f.name) === 'doc') throw new Error('Old .doc files aren’t supported — save as .docx first.')
    const h = host(1000)
    try {
      progress(0.1, `Laying out ${f.name}`)
      await renderAsync(await f.arrayBuffer(), h, h, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, experimental: true })
      await document.fonts?.ready
      const pages = [...h.querySelectorAll('section.docx')]
      const canvases = []
      for (const [i, s] of pages.entries()) {
        progress(0.15 + (i / pages.length) * 0.8, `Rendering page ${i + 1} of ${pages.length}`)
        canvases.push(await snap(s, 2))
      }
      out.push({ name: `${base(f.name)}.pdf`, blob: blobOf(await canvasesToPdf(canvases, 0.75 / 2), 'pdf') })
    } finally { h.remove() }
  }
  return out
}

export async function pptToPdf(files, _, progress) {
  const { init } = await import('pptx-preview')
  const out = []
  for (const f of files) {
    if (ext(f.name) === 'ppt') throw new Error('Old .ppt files aren’t supported — save as .pptx first.')
    const h = host(960)
    try {
      progress(0.05, `Reading ${f.name}`)
      const buf = await f.arrayBuffer()
      const { unzipSync, strFromU8 } = await import('fflate')
      const pres = strFromU8(unzipSync(new Uint8Array(buf), { filter: (e) => e.name === 'ppt/presentation.xml' })['ppt/presentation.xml'] || new Uint8Array())
      const [, cx, cy] = pres.match(/sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/) || [0, 16, 9]
      const viewer = init(h, { width: 960, height: Math.round((960 * cy) / cx), mode: 'list' })
      await viewer.preview(buf)
      await new Promise((r) => setTimeout(r, 300))
      const slides = [...h.querySelectorAll('.pptx-preview-slide-wrapper')]
      if (!slides.length) throw new Error('Couldn’t read any slides from this presentation.')
      const canvases = []
      for (const [i, s] of slides.entries()) {
        progress(0.1 + (i / slides.length) * 0.85, `Rendering slide ${i + 1} of ${slides.length}`)
        canvases.push(await snap(s, 2))
      }
      viewer.destroy?.()
      out.push({ name: `${base(f.name)}.pdf`, blob: blobOf(await canvasesToPdf(canvases, 0.75 / 2), 'pdf') })
    } finally { h.remove() }
  }
  return out
}

const TABLE_CSS = 'table{border-collapse:collapse;font:12px Arial,sans-serif}td,th{border:1px solid #bbb;padding:4px 6px;white-space:nowrap}tr:first-child td{background:#f1f1f1;font-weight:bold}h2{font:bold 15px Arial;margin:0 0 8px}'

export async function excelToPdf(files, { rowsPerPage = 40 }, progress) {
  const XLSX = await import('xlsx')
  const out = []
  for (const f of files) {
    const wb = XLSX.read(await f.arrayBuffer())
    const canvases = []
    for (const [si, name] of wb.SheetNames.entries()) {
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, blankrows: false, defval: '' })
      for (let r = 0; r < Math.max(aoa.length, 1); r += rowsPerPage) {
        progress((si + r / Math.max(aoa.length, 1)) / wb.SheetNames.length, `Rendering “${name}”`)
        const h = host(1123)
        h.style.padding = '28px'
        h.style.width = 'auto'
        const chunk = r ? [aoa[0], ...aoa.slice(r, r + rowsPerPage)] : aoa.slice(0, rowsPerPage)
        const esc = (v) => String(v).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
        h.innerHTML = `<style>${TABLE_CSS}</style><h2>${esc(name)}</h2><table>${chunk.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
        try { canvases.push(await snap(h, 1.6)) } finally { h.remove() }
      }
    }
    out.push({ name: `${base(f.name)}.pdf`, blob: blobOf(await canvasesToPdf(canvases, 0.75 / 1.6), 'pdf') })
  }
  return out
}

export async function htmlToPdf(files, { width }, progress) {
  const out = []
  for (const f of files) {
    progress(0.1, `Loading ${f.name}`)
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-same-origin') // no scripts
    frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:1200px;border:0`
    frame.srcdoc = await f.text()
    document.body.appendChild(frame)
    try {
      await new Promise((r) => { frame.onload = r; setTimeout(r, 4000) })
      const d = frame.contentDocument
      frame.style.height = `${Math.min(d.documentElement.scrollHeight, 30000)}px`
      progress(0.4, 'Rendering page…')
      const h2c = (await import('html2canvas')).default
      const c = await h2c(d.documentElement, { scale: 1.5, backgroundColor: '#fff', useCORS: true, logging: false, windowWidth: width, width, height: d.documentElement.scrollHeight })
      out.push({ name: `${base(f.name)}.pdf`, blob: blobOf(await canvasesToPdf(paginate(c), 0.75 / 1.5), 'pdf') })
    } finally { frame.remove() }
  }
  return out
}

// ---------- OCR ----------
export async function ocr(files, { lang, output }, progress) {
  const { createWorker } = await import('tesseract.js')
  let stage = ''
  let base0 = 0, span = 1
  const worker = await createWorker(lang, 1, {
    logger: (m) => { if (m.status === 'recognizing text') progress(base0 + m.progress * span, stage) },
  })
  const out = []
  try {
    for (const f of files) {
      const isPdf = ext(f.name) === 'pdf' || f.type === 'application/pdf'
      const merged = await PDFDocument.create()
      const texts = []
      const js = isPdf ? await openJs(f) : null
      const n = js ? js.numPages : 1
      for (let i = 0; i < n; i++) {
        stage = `Recognizing text · page ${i + 1} of ${n}`
        base0 = i / n; span = 1 / n
        progress(base0, stage)
        let img
        if (js) img = await renderPage(js, i, 2.2)
        else { const b = await loadImage(f); const [c, x] = canvas(b.width, b.height); x.drawImage(b, 0, 0); img = c }
        const { data } = await worker.recognize(img, {}, { text: true, pdf: output !== 'txt' })
        texts.push(data.text)
        if (data.pdf) {
          const page = await PDFDocument.load(new Uint8Array(data.pdf))
          for (const p of await merged.copyPages(page, page.getPageIndices())) merged.addPage(p)
        }
        img.width = 0
      }
      if (output !== 'txt') out.push({ name: `${base(f.name)}_ocr.pdf`, blob: blobOf(await merged.save({ useObjectStreams: true }), 'pdf') })
      if (output !== 'pdf') out.push({ name: `${base(f.name)}_ocr.txt`, blob: blobOf(texts.join('\n\n'), 'txt') })
    }
  } finally { await worker.terminate() }
  return out
}

// ---------- Compare ----------
export function diffLines(a, b) {
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const ops = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push(['=', a[i]]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', a[i++]])
    else ops.push(['+', b[j++]])
  }
  while (i < n) ops.push(['-', a[i++]])
  while (j < m) ops.push(['+', b[j++]])
  return ops
}

async function docLines(f, progress) {
  const js = await openJs(f)
  const lines = []
  for (let i = 0; i < js.numPages; i++) {
    progress?.(i / js.numPages)
    for (const r of (await pageLines(js, i)).rows) { const t = rowText(r); if (t) lines.push(t) }
  }
  return lines
}

export async function comparePdf([a, b], _, progress) {
  if (!b) throw new Error('Add two PDFs to compare.')
  const la = await docLines(a, (p) => progress(p * 0.4, `Reading ${a.name}`))
  const lb = await docLines(b, (p) => progress(0.4 + p * 0.4, `Reading ${b.name}`))
  if (la.length * lb.length > 25e6) throw new Error('These documents are too long to compare line by line in the browser.')
  progress(0.85, 'Finding differences…')
  const ops = diffLines(la, lb)
  const add = ops.filter((o) => o[0] === '+').length, del = ops.filter((o) => o[0] === '-').length
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Comparison</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:900px;margin:30px auto;padding:0 16px;color:#111}h1{letter-spacing:-.03em}.s{display:flex;gap:10px;margin:10px 0 24px}.s span{padding:4px 10px;border-radius:99px;font-weight:600}.l{padding:2px 10px;border-left:3px solid transparent;white-space:pre-wrap}.add{background:#e6f9ee;border-color:#22a35a}.del{background:#ffecec;border-color:#e5322d;text-decoration:line-through;color:#8a1c17}.eq{color:#666}</style>
<h1>PDF comparison</h1><p><b>A:</b> ${esc(a.name)}<br><b>B:</b> ${esc(b.name)}</p>
<div class="s"><span style="background:#e6f9ee">+${add} added</span><span style="background:#ffecec">−${del} removed</span></div>
${ops.map(([t, s]) => `<div class="l ${t === '+' ? 'add' : t === '-' ? 'del' : 'eq'}">${t === '=' ? '  ' : t + ' '}${esc(s)}</div>`).join('\n')}`
  return [{ name: `compare_${base(a.name)}_vs_${base(b.name)}.html`, blob: blobOf(html, 'html') }]
}
