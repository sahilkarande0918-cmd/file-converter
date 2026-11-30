import { base, blobOf, ext, targetBytes, fitNote } from './util.js'

// Every input family and the formats it can become.
export const KINDS = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'svg', 'ico', 'jfif'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', '3gp', 'wmv', 'flv', 'mpeg', 'mpg', 'ts', 'mts', 'm2ts', 'ogv', 'vob'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus', 'wma', 'amr', 'aiff', 'aif', 'caf', 'weba'],
  pdf: ['pdf'],
  word: ['docx'],
  slides: ['pptx'],
  sheet: ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'csv', 'tsv', 'numbers'],
  html: ['html', 'htm'],
  text: ['txt', 'md', 'markdown', 'json', 'xml', 'log', 'yaml', 'yml', 'ini', 'rtf'],
}
const VIDEO = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'gif']
const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']
export const TARGETS = {
  image: ['jpg', 'png', 'webp', 'avif', 'bmp', 'ico', 'pdf'],
  video: [...VIDEO, ...AUDIO],
  audio: AUDIO,
  pdf: ['docx', 'pptx', 'xlsx', 'txt', 'jpg', 'png'],
  word: ['pdf'],
  slides: ['pdf'],
  sheet: ['xlsx', 'csv', 'json', 'html', 'ods', 'pdf'],
  html: ['pdf'],
  text: ['pdf'],
}

export function kindOf(f) {
  const e = ext(f.name)
  for (const [k, list] of Object.entries(KINDS)) if (list.includes(e)) return k
  if (f.type.startsWith('image/')) return 'image'
  if (f.type.startsWith('video/')) return 'video'
  if (f.type.startsWith('audio/')) return 'audio'
  return null
}

export const targetsFor = (files) => {
  const k = files[0] && kindOf(files[0])
  return (TARGETS[k] || []).filter((t) => t !== ext(files[0].name))
}

async function sheetConvert(files, format, progress) {
  const XLSX = await import('xlsx')
  const out = []
  for (const [i, f] of files.entries()) {
    progress(i / files.length, `Converting ${f.name}`)
    const wb = XLSX.read(await f.arrayBuffer())
    const first = wb.Sheets[wb.SheetNames[0]]
    let data
    if (format === 'json') data = JSON.stringify(Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(wb.Sheets[n])])), null, 2)
    else if (format === 'csv') data = XLSX.utils.sheet_to_csv(first)
    else if (format === 'html') data = XLSX.utils.sheet_to_html(first)
    else data = XLSX.write(wb, { type: 'array', bookType: format })
    out.push({ name: `${base(f.name)}.${format}`, blob: blobOf(data, format) })
  }
  return out
}

async function textToPdf(files, progress) {
  const { htmlToPdf } = await import('./office.js')
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
  const wrapped = await Promise.all(files.map(async (f) => new File([`<pre style="font:13px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;margin:40px">${esc(await f.text())}</pre>`], `${base(f.name)}.html`, { type: 'text/html' })))
  return htmlToPdf(wrapped, { width: 794 }, progress)
}

export async function convertAny(files, { format }, progress) {
  const kind = kindOf(files[0])
  if (!kind) throw new Error(`Sorry, “.${ext(files[0].name)}” files aren't supported yet.`)
  if (files.some((f) => kindOf(f) !== kind)) throw new Error('Convert one type of file at a time (e.g. all images or all videos).')
  if (!format || !TARGETS[kind].includes(format)) throw new Error('Pick an output format.')
  const pdf = () => import('./pdf.js')
  const office = () => import('./office.js')
  const media = () => import('./media.js')
  const image = () => import('./image.js')
  switch (kind) {
    case 'image': return format === 'pdf' ? (await pdf()).imagesToPdf(files, { size: 'fit' }, progress) : (await image()).convertImages(files, { format, quality: 92 }, progress)
    case 'video':
    case 'audio': return (await media()).convertMedia(files, { format, fast: true }, progress)
    case 'pdf': {
      const o = await office()
      const each = async (fn, opts) => (await Promise.all(files.map((f) => fn([f], opts, progress)))).flat()
      if (format === 'docx') return each(o.pdfToWord, { mode: 'text' })
      if (format === 'pptx') return each(o.pdfToPpt, {})
      if (format === 'xlsx') return each(o.pdfToExcel, { layout: 'pages' })
      if (format === 'txt') return each(o.pdfToText, {})
      return (await pdf()).toImages(files, { format, dpi: 150 }, progress)
    }
    case 'word': return (await office()).wordToPdf(files, {}, progress)
    case 'slides': return (await office()).pptToPdf(files, {}, progress)
    case 'sheet': return format === 'pdf' ? (await office()).excelToPdf(files, { rowsPerPage: 40 }, progress) : sheetConvert(files, format, progress)
    case 'html': return (await office()).htmlToPdf(files, { width: 1024 }, progress)
    case 'text': return textToPdf(files, progress)
  }
}

// ---------- compress anything ----------
const OFFICE = ['docx', 'pptx', 'xlsx', 'odt', 'odp', 'ods', 'epub']

async function compressOffice(f, level, progress) {
  const { unzipSync, zipSync } = await import('fflate')
  const { compressImages } = await import('./image.js')
  const files = unzipSync(new Uint8Array(await f.arrayBuffer()))
  const media = Object.keys(files).filter((n) => /\/media\/|^Pictures\//.test(n) && /\.(jpe?g|png)$/i.test(n) && files[n].length > 50_000)
  for (const [i, n] of media.entries()) {
    progress(i / Math.max(1, media.length), 'Optimizing embedded images…')
    try {
      const [r] = await compressImages([new File([files[n]], n.split('/').pop())], { level }, () => {})
      if (r.blob.size < files[n].length) files[n] = new Uint8Array(await r.blob.arrayBuffer())
    } catch { /* keep original */ }
  }
  const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([n, d]) => [n, [d, { level: n === 'mimetype' ? 0 : 9 }]])))
  return zipped.length < f.size ? new Blob([zipped], { type: f.type }) : f
}

// Streams any file through DEFLATE into a .zip — chunked, so size is only limited by the device.
async function zipFile(f, progress) {
  const { Zip, ZipDeflate } = await import('fflate')
  const chunks = []
  let error = null
  const zip = new Zip((err, data) => (err ? (error = err) : chunks.push(data))) // sync deflate → callbacks fire inline
  const entry = new ZipDeflate(f.name, { level: 9 })
  zip.add(entry)
  const reader = f.stream().getReader()
  let read = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (error) throw error
    if (done) { entry.push(new Uint8Array(0), true); break }
    entry.push(value)
    read += value.length
    progress(read / f.size, `Packing ${f.name}`)
  }
  zip.end()
  if (error) throw error
  return new Blob(chunks, { type: 'application/zip' })
}

export async function compressAny(files, opts, progress) {
  const { level } = opts
  const target = targetBytes(opts)
  const out = []
  for (const [i, f] of files.entries()) {
    const p = (x, l) => progress((i + Math.min(1, x)) / files.length, l)
    const kind = kindOf(f)
    const e = ext(f.name)
    let res
    if (kind === 'image' && ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'bmp', 'avif', 'jfif'].includes(e)) res = (await (await import('./image.js')).compressImages([f], opts, p))[0]
    else if (kind === 'video') res = (await (await import('./media.js')).compressVideo([f], opts, p))[0]
    else if (kind === 'audio') res = (await (await import('./media.js')).compressAudio([f], opts, p))[0]
    else if (kind === 'pdf') res = (await (await import('./pdf.js')).compress([f], opts, p))[0]
    else if (OFFICE.includes(e)) res = { name: `${base(f.name)}_compressed.${e}`, blob: await compressOffice(f, target ? 'extreme' : level, p) }
    else res = { name: `${f.name}.zip`, blob: await zipFile(f, p) }
    if (target && !res.note) res.note = fitNote(res.blob.size <= target, target)
    out.push(res)
  }
  return out
}
