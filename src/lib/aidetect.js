import { base, blobOf, ext } from './util.js'
import { segment, sentences, stylometry, tellsIn, wordCount, isProtected, lostFacts } from './aitext.js'

// ---------- text extraction (structure-aware: paragraphs + headings) ----------
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'

const blocks = (text) => text.replace(/\r/g, '').split(/\n\s*\n/).map((t) => t.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)

async function fromDocx(file) {
  const { unzipSync, strFromU8 } = await import('fflate')
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const xml = new DOMParser().parseFromString(strFromU8(zip['word/document.xml']), 'application/xml')
  const paragraphs = []
  for (const p of xml.getElementsByTagNameNS(W, 'p')) {
    let text = ''
    for (const n of p.getElementsByTagNameNS(W, '*')) {
      if (n.localName === 't') text += n.textContent
      else if (n.localName === 'tab') text += ' '
    }
    if (!text.trim()) continue
    const style = p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || ''
    paragraphs.push({ text: text.trim(), heading: /^(heading|title|subtitle)/i.test(style) || !!p.getElementsByTagNameNS(W, 'outlineLvl')[0], node: p })
  }
  return { kind: 'docx', paragraphs, docx: { zip, xml } }
}

async function fromPdf(file) {
  const { openJs, pageLines } = await import('./pdfjs.js')
  const { rowText } = await import('./office.js')
  const js = await openJs(file)
  const paragraphs = []
  for (let i = 0; i < js.numPages; i++) {
    const { rows } = await pageLines(js, i)
    let cur = null, prev = null
    for (const r of rows) {
      const t = rowText(r)
      if (!t) continue
      const gap = prev ? r.top - prev.top : 0
      const heading = r.items.every((it) => it.bold) && wordCount(t) < 14 || (prev && r.size > prev.size * 1.25 && wordCount(t) < 14)
      if (!cur || heading || cur.heading || gap > r.size * 1.9 || Math.abs(r.size - prev.size) > 1.5) {
        cur = { text: t, heading: !!heading }
        paragraphs.push(cur)
      } else cur.text = cur.text.endsWith('-') ? cur.text.slice(0, -1) + t : `${cur.text} ${t}`
      prev = r
    }
  }
  return { kind: 'pdf', paragraphs }
}

async function fromPptx(file) {
  const { unzipSync, strFromU8 } = await import('fflate')
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) })
  const names = Object.keys(zip).sort((a, b) => +a.match(/\d+/g).pop() - +b.match(/\d+/g).pop())
  const paragraphs = []
  for (const n of names) {
    const xml = new DOMParser().parseFromString(strFromU8(zip[n]), 'application/xml')
    for (const sp of xml.getElementsByTagNameNS(P, 'sp')) {
      const title = /title/i.test(sp.getElementsByTagNameNS(P, 'ph')[0]?.getAttribute('type') || '')
      for (const p of sp.getElementsByTagNameNS(A, 'p')) {
        const text = [...p.getElementsByTagNameNS(A, 't')].map((t) => t.textContent).join('').trim()
        if (text) paragraphs.push({ text, heading: title })
      }
    }
  }
  return { kind: 'pptx', paragraphs }
}

function fromHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style,noscript,nav,footer').forEach((e) => e.remove())
  const paragraphs = [...doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,td,pre')]
    .filter((e) => !e.querySelector('p,li,h1,h2,h3'))
    .map((e) => ({ text: e.textContent.replace(/\s+/g, ' ').trim(), heading: /^H\d$/.test(e.tagName) }))
    .filter((p) => p.text)
  return { kind: 'html', paragraphs }
}

function fromPlain(text, kind = 'txt') {
  const paragraphs = []
  for (const b of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean)
    // markdown headings / list items stay on their own lines; prose lines are joined
    let buf = []
    const flush = () => buf.length && paragraphs.push({ text: buf.join(' '), heading: false }) && (buf = [])
    for (const l of lines) {
      if (/^#{1,6}\s/.test(l)) { flush(); paragraphs.push({ text: l, heading: true }) } else if (/^([-*+]|\d+[.)])\s/.test(l)) { flush(); paragraphs.push({ text: l, heading: false }) } else buf.push(l)
    }
    flush()
  }
  return { kind, paragraphs }
}

async function fromImage(file, progress) {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, { logger: (m) => m.status === 'recognizing text' && progress?.(m.progress * 0.3, 'Reading text from the image…') })
  try { return { kind: 'image', paragraphs: blocks((await worker.recognize(file)).data.text).map((text) => ({ text, heading: false })) } } finally { await worker.terminate() }
}

export async function extractDocument(file, progress) {
  const e = ext(file.name)
  let doc
  if (e === 'docx') doc = await fromDocx(file)
  else if (e === 'pdf') doc = await fromPdf(file)
  else if (e === 'pptx') doc = await fromPptx(file)
  else if (e === 'html' || e === 'htm') doc = fromHtml(await file.text())
  else if (file.type.startsWith('image/')) doc = await fromImage(file, progress)
  else if (['txt', 'md', 'markdown', 'rtf', 'csv', 'log', ''].includes(e) || file.type.startsWith('text/')) doc = fromPlain(await file.text(), e === 'md' || e === 'markdown' ? 'md' : 'txt')
  else throw new Error(`Can't read text from .${e} files. Try PDF, Word (.docx), PowerPoint (.pptx), text, HTML or an image.`)
  if (!doc.paragraphs.some((p) => wordCount(p.text) > 3)) throw new Error('No readable text found in this file. If it is a scan, try uploading it as an image so we can OCR it.')
  return { ...doc, name: file.name }
}

export const fromText = (text) => ({ ...fromPlain(text), name: 'pasted-text.txt' })

// ---------- on-device classifier ----------
// Two independent on-device detectors:
//  - tmr: RoBERTa-base (MIT), trained on RAID incl. paraphrase attacks — robust, Turnitin-class. Primary.
//  - fakespot: Mozilla Fakespot RoBERTa-base (Apache-2.0) — a standard detector, like most free sites. Second opinion.
export const DETECTORS = {
  tmr: { id: 'onnx-community/tmr-ai-text-detector-ONNX', name: 'Robust detector', note: 'RoBERTa trained against paraphrasing attacks (like Turnitin)' },
  fakespot: { id: 'amankrai28/fakespot-roberta-ai-detector-onnx', name: 'Standard detector', note: 'Mozilla Fakespot RoBERTa (like most free checkers)' },
}
const loaded = {}
async function classifier(which, progress) {
  loaded[which] ||= (async () => {
    const T = await import('@huggingface/transformers')
    T.env.allowLocalModels = false
    const bytes = {}
    return T.pipeline('text-classification', DETECTORS[which].id, {
      dtype: 'q8', device: 'wasm',
      progress_callback: (e) => {
        if (e.status !== 'progress' || !e.total) return
        bytes[e.file] = [e.loaded, e.total]
        const [l, t] = Object.values(bytes).reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0])
        progress?.((l / t) * 0.35, t > 5e6 ? `Downloading ${DETECTORS[which].name.toLowerCase()} (${Math.round(t / 1e6)} MB, first time only)…` : 'Loading detector…')
      },
    })
  })().catch((e) => { loaded[which] = null; throw e })
  return loaded[which]
}

export async function aiProbability(texts, progress, from = 0.35, to = 1, which = 'tmr') {
  const run = await classifier(which, progress)
  const out = []
  for (const [i, t] of texts.entries()) {
    progress?.(from + ((to - from) * i) / texts.length, `Analyzing passage ${i + 1} of ${texts.length}…`)
    const res = await run(t, { top_k: null })
    const list = Array.isArray(res[0]) ? res[0] : res
    out.push(list.find((r) => /^ai$/i.test(r.label))?.score ?? 0)
  }
  return out
}

// Whole-document score from another detector (word-weighted over the same segments).
export async function secondOpinion(paragraphs, progress) {
  const segs = segment(paragraphs)
  const probs = await aiProbability(segs.map((s) => s.text), progress, 0.35, 1, 'fakespot')
  const n = segs.reduce((a, s) => a + wordCount(s.text), 0)
  return Math.round((100 * segs.reduce((a, s, k) => a + probs[k] * wordCount(s.text), 0)) / n)
}

// ---------- full analysis ----------
export async function analyze(doc, progress, range = [0.35, 1]) {
  const paras = doc.paragraphs
  const segs = segment(paras)
  if (!segs.length) throw new Error('Not enough prose to analyze (headings only).')
  const probs = await aiProbability(segs.map((s) => s.text), progress, ...range)
  const paraScore = paras.map(() => null)
  const acc = paras.map(() => [0, 0])
  segs.forEach((s, k) => { const n = wordCount(s.text); for (const i of s.paras) { acc[i][0] += probs[k] * n; acc[i][1] += n } })
  acc.forEach(([v, n], i) => { if (n) paraScore[i] = v / n })
  const totalWords = segs.reduce((a, s) => a + wordCount(s.text), 0)
  const classifier = segs.reduce((a, s, k) => a + probs[k] * wordCount(s.text), 0) / totalWords
  const prose = paras.filter((p) => !p.heading).map((p) => p.text).join('\n\n')
  const style = stylometry(prose)
  // Final score = the classifier (it does the heavy lifting); style is shown as a second opinion.
  const score = Math.round(classifier * 100)
  const tellCounts = {}
  const detail = paras.map((p, i) => ({
    heading: p.heading,
    score: paraScore[i],
    sentences: p.heading ? [{ text: p.text, reasons: [] }] : sentences(p.text).map((s) => {
      const reasons = tellsIn(s)
      for (const r of reasons) if (r.startsWith('“')) tellCounts[r] = (tellCounts[r] || 0) + 1
      return { text: s, reasons }
    }),
  }))
  const risks = []
  if (totalWords < 150) risks.push('Short text (under 150 words) — every detector is unreliable at this length.')
  if (style.parts.contractions > 0.9 && style.grade > 14) risks.push('Very formal, technical writing — detectors (including Turnitin and GPTZero) over-flag this style.')
  const personal = ((prose.match(/\b(I|me|my|we|our|us|you|your)\b/gi) || []).length / Math.max(1, style.words)) * 100
  if (personal < 0.3 && style.grade > 11 && totalWords > 150) risks.push('Impersonal, reference-style writing (encyclopedia, report, legal or technical text). Detectors — this one included — often over-flag this style: in our tests a 2021 Wikipedia article scored 94%. Treat the score with caution.')
  if (style.lexicalDiversity < 0.45) risks.push('Low vocabulary variety — common in non-native English, which detectors are known to misjudge.')
  const agree = Math.abs(score - style.style) <= 30
  return {
    score, classifier: score, styleScore: style.style, agree, style, words: totalWords,
    verdict: score >= 70 ? 'Likely AI-generated' : score >= 35 ? 'Mixed — parts look AI-written' : 'Likely human-written',
    confidence: totalWords < 150 ? 'Low' : totalWords < 400 ? 'Medium' : 'High',
    paraScore, detail, risks,
    tells: Object.entries(tellCounts).sort((a, b) => b[1] - a[1]).slice(0, 14),
    segments: segs.map((s, k) => ({ paras: s.paras, p: probs[k] })),
  }
}

// ---------- humanize: detect → rewrite flagged paragraphs → re-detect, keep the best version ----------
async function rewrite(texts, opts, onWait) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch('/api/humanize', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paragraphs: texts, ...opts }) })
    const data = await r.json().catch(() => ({}))
    if (r.ok) return data.paragraphs
    if (r.status === 429) { // free-tier rate limit: wait and retry
      const s = Math.min(60, +(r.headers.get('retry-after') || data.retryAfter || 10))
      onWait?.(s)
      await new Promise((res) => setTimeout(res, s * 1000))
      continue
    }
    throw new Error(data.message || `Humanizer error (${r.status})`)
  }
  throw new Error('The free AI rewriting quota is busy right now. Please try again in a minute.')
}

const batchesOf = (idx, texts, maxWords = 450) => {
  const out = [[]]
  let n = 0
  for (const i of idx) {
    const w = wordCount(texts[i])
    if (n + w > maxWords && out.at(-1).length) { out.push([]); n = 0 }
    out.at(-1).push(i); n += w
  }
  return out.filter((b) => b.length)
}

export async function humanize(doc, before, { tone = 'natural', rounds = 3, target = 15 }, progress) {
  let texts = doc.paragraphs.map((p) => p.text)
  let scores = [...before.paraScore]
  const original = [...texts]
  const log = [{ round: 0, score: before.score }]
  let current = before
  for (let round = 1; round <= rounds; round++) {
    const threshold = round === 1 ? 0.2 : 0.35
    const todo = doc.paragraphs.map((p, i) => i).filter((i) => !isProtected(doc.paragraphs[i]) && (scores[i] ?? 0) > threshold)
    if (!todo.length || current.score <= target) break
    const batches = batchesOf(todo, texts)
    const next = [...texts]
    for (const [b, idx] of batches.entries()) {
      const span = 0.75 / rounds
      const base0 = ((round - 1) / rounds) * 0.75
      progress(base0 + (span * b) / batches.length, `Round ${round}: rewriting ${idx.length} paragraph${idx.length > 1 ? 's' : ''} (${b + 1}/${batches.length})…`)
      let out
      try {
        out = await rewrite(idx.map((i) => texts[i]), { tone, strength: round === 1 ? 'normal' : 'strong' },
          (s) => progress(null, `Free API rate limit — continuing in ${s}s…`))
      } catch (e) {
        if (round === 1 && b === 0) throw e // nothing done yet: surface the error
        console.warn('Rewrite batch failed, keeping earlier text:', e.message)
        continue
      }
      idx.forEach((i, k) => {
        const t = out?.[k]?.trim()
        const ratio = t ? wordCount(t) / wordCount(texts[i]) : 0
        // never accept a rewrite that drops a number, date or citation from the original
        if (t && ratio > 0.55 && ratio < 1.7 && !lostFacts(original[i], t).length) next[i] = t
      })
    }
    progress(((round - 0.2) / rounds) * 0.75, `Round ${round}: re-checking AI score…`)
    const trial = await analyze({ ...doc, paragraphs: doc.paragraphs.map((p, i) => ({ ...p, text: next[i] })) }, null)
    // keep per paragraph whichever version scored lower (never make a paragraph worse)
    texts = texts.map((t, i) => (trial.paraScore[i] != null && trial.paraScore[i] <= (scores[i] ?? 1) + 0.02 ? next[i] : t))
    current = await analyze({ ...doc, paragraphs: doc.paragraphs.map((p, i) => ({ ...p, text: texts[i] })) }, null)
    scores = current.paraScore
    log.push({ round, score: current.score })
  }
  progress(0.97, 'Preparing your humanized document…')
  const changes = original.map((t, i) => ({ i, before: t, after: texts[i], changed: t !== texts[i], lost: lostFacts(t, texts[i]) }))
  return { texts, after: current, log, changes }
}

// ---------- export in the original format where possible ----------
export async function exportDocument(doc, texts) {
  const name = base(doc.name)
  const out = [{ name: `${name}_humanized.txt`, blob: blobOf(doc.paragraphs.map((p, i) => texts[i]).join('\n\n'), 'txt') }]
  if (doc.kind === 'docx') {
    // Write the new text back into the ORIGINAL Word file: styles, images, tables, headers all kept.
    const { zipSync, strToU8 } = await import('fflate')
    doc.paragraphs.forEach((p, i) => {
      if (texts[i] === p.text) return
      const ts = p.node.getElementsByTagNameNS(W, 't')
      if (!ts.length) return
      ts[0].textContent = texts[i]
      ts[0].setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
      for (let k = 1; k < ts.length; k++) ts[k].textContent = ''
    })
    const files = { ...doc.docx.zip, 'word/document.xml': strToU8(new XMLSerializer().serializeToString(doc.docx.xml)) }
    out.unshift({ name: `${name}_humanized.docx`, blob: blobOf(zipSync(files), 'docx') })
  } else if (doc.kind === 'md') {
    out.unshift({ name: `${name}_humanized.md`, blob: blobOf(texts.join('\n\n'), 'md') })
  } else {
    const { Document, Packer, Paragraph, HeadingLevel } = await import('docx')
    const children = doc.paragraphs.map((p, i) => new Paragraph(p.heading ? { text: texts[i], heading: HeadingLevel.HEADING_2 } : { text: texts[i], spacing: { after: 160 } }))
    out.unshift({ name: `${name}_humanized.docx`, blob: await Packer.toBlob(new Document({ sections: [{ children }] })) })
  }
  return out
}
