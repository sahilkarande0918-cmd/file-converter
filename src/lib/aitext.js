// Pure text analysis (no browser APIs) — sentence splitting, segmentation, stylometry, diff,
// cross-document similarity. Tested by scripts/check.mjs.

// ---------- sentences & segments ----------
const ABBR = /^\(?(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Fig|No|Inc|Ltd|Co|U\.S|\p{L})\.$/iu

// Split on . ! ? … only where the next word starts a sentence and the token before isn't an abbreviation.
export function sentences(text) {
  const out = []
  let start = 0
  for (const m of text.matchAll(/[.!?…]+["'’”)\]]*(?=\s|$)/g)) {
    const end = m.index + m[0].length
    const after = text.slice(end).trimStart()
    if (after && !/^["'‘“(\[]?[\p{Lu}\p{N}]/u.test(after)) continue
    if (m[0] === '.' && ABBR.test(text.slice(start, end).trim().split(/\s+/).pop())) continue
    const s = text.slice(start, end).trim()
    if (s) out.push(s)
    start = end
  }
  const rest = text.slice(start).trim()
  if (rest) out.push(rest)
  return out
}

export const words = (s) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []
export const wordCount = (s) => words(s).length

// Paragraphs that should never be rewritten (headings, list labels, references, code, very short lines).
export function isProtected(p) {
  const t = p.text.trim()
  return p.heading || wordCount(t) < 8 || /^(references|bibliography|works cited)\b/i.test(t) || /^\s*(\[\d+\]|https?:\/\/)/.test(t)
}

// Group paragraphs into ~30–320-word segments for the classifier, never splitting a paragraph
// across segments (so per-paragraph results stay meaningful).
export function segment(paragraphs, min = 30, max = 320) {
  const segs = []
  let cur = null
  paragraphs.forEach((p, i) => {
    if (p.heading || !p.text.trim()) return
    const n = wordCount(p.text)
    if (n > max) {
      // long paragraph: split by sentences into several segments that all point at this paragraph
      let part = []
      let pn = 0
      // unpunctuated runs (bad PDF extraction) are cut into word windows so nothing exceeds the model's input
      const pieces = sentences(p.text).flatMap((s) => {
        const w = s.split(/\s+/)
        return w.length <= max ? [s] : Array.from({ length: Math.ceil(w.length / max) }, (_, k) => w.slice(k * max, k * max + max).join(' '))
      })
      for (const s of pieces) {
        part.push(s)
        pn += wordCount(s)
        if (pn >= max * 0.75) { segs.push({ paras: [i], text: part.join(' ') }); part = []; pn = 0 }
      }
      if (part.length) segs.push({ paras: [i], text: part.join(' ') })
      cur = null
      return
    }
    if (cur && wordCount(cur.text) < min) { cur.paras.push(i); cur.text += '\n' + p.text; return }
    cur = { paras: [i], text: p.text }
    segs.push(cur)
  })
  return segs
}

// ---------- stylometry: explainable "AI tells" ----------
export const AI_PHRASES = [
  'delve', 'delves', 'delving', 'tapestry', 'testament to', 'in today\'s fast-paced', 'in today’s fast-paced', 'ever-evolving', 'ever-changing',
  'landscape', 'realm', 'navigate the', 'navigating the', 'it is important to note', 'it\'s important to note', 'it is worth noting', 'it\'s worth noting',
  'in conclusion', 'furthermore', 'moreover', 'additionally', 'in summary', 'overall,', 'ultimately,', 'plays a crucial role', 'plays a pivotal role',
  'crucial', 'pivotal', 'paramount', 'seamless', 'seamlessly', 'robust', 'leverage', 'leveraging', 'utilize', 'utilizing', 'foster', 'fostering',
  'holistic', 'multifaceted', 'nuanced', 'intricate', 'intricacies', 'underscores', 'underscore', 'showcasing', 'showcases', 'harness', 'harnessing',
  'embark', 'unlock the', 'unleash', 'elevate', 'game-changer', 'cutting-edge', 'a myriad of', 'myriad', 'plethora', 'vibrant', 'bustling',
  'not only', 'but also', 'whether you\'re', 'whether you are', 'when it comes to', 'at the end of the day', 'serves as a', 'stands as a',
  'commendable', 'meticulous', 'meticulously', 'notably', 'significantly', 'invaluable', 'enhance', 'enhancing', 'streamline', 'comprehensive',
  'dynamic', 'transformative', 'groundbreaking', 'resonate', 'resonates', 'shed light', 'sheds light', 'a deeper understanding', 'key takeaway',
]
const PHRASE_RE = new RegExp(`\\b(${AI_PHRASES.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
const TRANSITION_START = /^(however|furthermore|moreover|additionally|consequently|therefore|thus|in addition|overall|ultimately|in conclusion|similarly|notably|importantly)\b/i

export function tellsIn(sentence) {
  const found = new Set()
  for (const m of sentence.matchAll(PHRASE_RE)) found.add(m[1].toLowerCase())
  const reasons = [...found].map((w) => `“${w}”`)
  if (TRANSITION_START.test(sentence)) reasons.push('starts with a stock transition')
  if (/—/.test(sentence)) reasons.push('em dash')
  if (/\b(\w+), (\w+),? and (\w+)\b/.test(sentence) && wordCount(sentence) > 14) reasons.push('rule-of-three list')
  return reasons
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) }

function syllables(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, '')
  if (w.length <= 3) return 1
  return Math.max(1, (w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g) || []).length)
}

// Writing metrics + a 0–100 style score (how "machine-like" the surface style is). Explainable by design.
export function stylometry(text) {
  const sents = sentences(text)
  const lens = sents.map(wordCount).filter(Boolean)
  const ws = words(text)
  const n = ws.length || 1
  const lower = ws.map((w) => w.toLowerCase())
  const burstiness = mean(lens) ? sd(lens) / mean(lens) : 0 // coefficient of variation of sentence length
  const tells = [...text.matchAll(PHRASE_RE)].length
  const tellRate = (tells / n) * 100
  const ttr = new Set(lower.slice(0, 400)).size / Math.min(n, 400) // type–token ratio on a fixed window
  const contractions = (text.match(/\b(?:\w+n['’]t|\w+['’](?:re|ve|ll|d|m)|(?:it|that|there|what|he|she|let|who|here)['’]s)\b/gi) || []).length / n * 100
  const transitionStarts = sents.filter((s) => TRANSITION_START.test(s)).length / (sents.length || 1)
  const emDash = (text.match(/—/g) || []).length / n * 100
  const syl = ws.reduce((a, w) => a + syllables(w), 0)
  const flesch = 206.835 - 1.015 * (n / (sents.length || 1)) - 84.6 * (syl / n)
  const grade = 0.39 * (n / (sents.length || 1)) + 11.8 * (syl / n) - 15.59
  // Each signal mapped to 0..1 "AI-ness", then weighted.
  const clamp = (x) => Math.max(0, Math.min(1, x))
  const parts = {
    uniformity: clamp((0.62 - burstiness) / 0.37), // humans ~0.6+, LLMs often ~0.25–0.4
    vocabulary: clamp(tellRate / 2.2),
    transitions: clamp(transitionStarts / 0.3),
    contractions: clamp(1 - contractions / 1.2),
    emDash: clamp(emDash / 0.8),
  }
  const style = Math.round(100 * (0.34 * parts.uniformity + 0.34 * parts.vocabulary + 0.14 * parts.transitions + 0.12 * parts.contractions + 0.06 * parts.emDash))
  return {
    words: ws.length, sentences: sents.length, avgSentence: +mean(lens).toFixed(1), burstiness: +burstiness.toFixed(2),
    lexicalDiversity: +ttr.toFixed(2), aiPhrases: tells, contractionsPer100: +contractions.toFixed(2), flesch: Math.round(flesch), grade: +grade.toFixed(1),
    sentenceLengths: lens, parts, style,
  }
}

// ---------- word-level diff (LCS) ----------
export function wordDiff(a, b) {
  const A = a.split(/(\s+)/).filter(Boolean), B = b.split(/(\s+)/).filter(Boolean)
  if (A.length * B.length > 4e6) return [['-', a], ['+', b]]
  const dp = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1))
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const ops = []
  const push = (t, s) => (ops.length && ops.at(-1)[0] === t ? (ops.at(-1)[1] += s) : ops.push([t, s]))
  let i = 0, j = 0
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { push('=', A[i]); i++; j++ } else if (dp[i + 1][j] >= dp[i][j + 1]) push('-', A[i++]); else push('+', B[j++])
  }
  while (i < A.length) push('-', A[i++])
  while (j < B.length) push('+', B[j++])
  return ops
}

// Facts that must survive a rewrite: numbers, years, percentages, citations, capitalised names.
export function factsOf(text) {
  const nums = text.match(/\d+(?:[.,]\d+)*%?/g) || []
  const cites = text.match(/\[[^\]]{1,30}\]|\([A-Z][^()]{1,40}\d{4}\)/g) || []
  return [...new Set([...nums, ...cites])]
}
// "27 percent", "27 per cent" and "27 %" all keep the fact "27%".
const normFacts = (t) => t.replace(/(\d+(?:[.,]\d+)*)\s*(?:%|percent\b|per cent\b|pct\b)/gi, '$1%')
export const lostFacts = (before, after) => { const a = normFacts(after); return factsOf(before).filter((f) => !a.includes(f)) }

// ---------- cross-document similarity (plagiarism between uploaded files) ----------
function shingles(text, k = 7) {
  const w = words(text.toLowerCase())
  const set = new Map()
  for (let i = 0; i + k <= w.length; i++) set.set(w.slice(i, i + k).join(' '), i)
  return { set, w }
}

export function similarity(a, b, k = 7) {
  const A = shingles(a, k), B = shingles(b, k)
  let shared = 0
  const hitsA = new Set()
  for (const [s, i] of A.set) if (B.set.has(s)) { shared++; for (let x = i; x < i + k; x++) hitsA.add(x) }
  const union = A.set.size + B.set.size - shared
  // matched passages: contiguous runs of matched word positions in A
  const runs = []
  let start = -1
  const idx = [...hitsA].sort((x, y) => x - y)
  idx.forEach((x, n) => {
    if (start < 0) start = x
    if (idx[n + 1] !== x + 1) { if (x - start + 1 >= k + 3) runs.push(A.w.slice(start, x + 1).join(' ')); start = -1 }
  })
  return {
    jaccard: union ? shared / union : 0,
    coverageA: A.w.length ? hitsA.size / A.w.length : 0,
    passages: runs.sort((x, y) => y.length - x.length).slice(0, 8),
  }
}

// ---------- writing fingerprint (authorship match) ----------
const FUNCTION_WORDS = 'the of and a to in is that it for as with was on be by this are or from at not but have an they which you we his her she he one all their there been has were would will can if more so what about when also than into its only other some could them these then may our like just very really even much'.split(' ')

export function styleVector(text) {
  const st = stylometry(text)
  const lower = words(text.toLowerCase())
  const n = lower.length || 1
  const freq = Object.fromEntries(FUNCTION_WORDS.map((w) => [w, 0]))
  for (const w of lower) if (w in freq) freq[w]++
  const punct = (re) => ((text.match(re) || []).length / n) * 100
  return [
    st.avgSentence / 25, st.burstiness, st.lexicalDiversity, st.contractionsPer100 / 3,
    // rare punctuation is damped so one '?' in a short sample can't dominate
    punct(/,/g) / 8, ...[/;/g, /[()]/g, /\?/g, /!/g, /—|–/g].map((re) => Math.min(1, punct(re) / 3)),
    ...FUNCTION_WORDS.map((w) => (freq[w] / n) * 20),
  ]
}

// 0..100: how closely two texts share the same writing habits. Each habit is compared directly
// (sentence length, rhythm, vocabulary, punctuation); function-word usage adds a smaller signal.
export function styleMatch(a, b) {
  const x = styleVector(a), y = styleVector(b)
  const W = [1.5, 2.5, 1, 1.5, 0.75, 0.4, 0.4, 0.4, 0.4, 0.4] // rhythm & contractions are the most stable habits
  const coreScore = x.slice(0, 10).reduce((s, v, i) => s + W[i] * Math.exp(-Math.abs(v - y[i]) / 0.25), 0) / W.reduce((s, w) => s + w, 0)
  const fx = x.slice(10), fy = y.slice(10)
  const fw = fx.reduce((s, v, i) => s + v * fy[i], 0) / (Math.hypot(...fx) * Math.hypot(...fy) || 1)
  return Math.round(100 * (0.75 * coreScore + 0.25 * fw))
}

// ---------- rejoin documents saved one visual line per paragraph (common after PDF→Word) ----------
const ENDS = /[.!?:;”"')\]…]$/
const HEADINGISH = (t) => wordCount(t) < 14 && (/^[A-Z][A-Z0-9 ,:&()/–-]{3,}$/.test(t) || /^(\d+(\.\d+)*\.?\s+\S|(chapter|appendix|table|fig(ure)?)\b)/i.test(t))
const LISTISH = (t) => /^([-*•▪◦☐☒✓]|\(?[a-z0-9]{1,2}[.)])\s/i.test(t)

// Returns logical paragraphs; each keeps `parts` (indices into the input) so edits can be written back.
export function joinLines(paragraphs, sameContainer = () => true) {
  const out = []
  paragraphs.forEach((p, i) => {
    const t = p.text.trim()
    const prev = out.at(-1)
    const canJoin = prev && !prev.heading && !p.heading && !HEADINGISH(t) && !LISTISH(t) && !ENDS.test(prev.text) &&
      sameContainer(paragraphs[prev.parts.at(-1)], p) && wordCount(prev.text) >= 4
    if (canJoin) {
      // a hyphen ending a Word line is almost always a real compound ("Arduino-" + "based"), so keep it
      prev.text = prev.text.endsWith('-') ? prev.text + t : `${prev.text} ${t}`
      prev.parts.push(i)
    } else out.push({ ...p, text: t, heading: p.heading || (HEADINGISH(t) && !ENDS.test(t)), parts: [i] })
  })
  return out
}

// ---------- qualifying prose (like Turnitin, only real prose sentences are scored) ----------
// Contents pages (dot leaders), figure/diagram label soup and table rows say nothing about authorship
// and inflate AI scores, so they are excluded from scoring.
export function isProse(text) {
  const t = text.trim()
  const n = wordCount(t)
  if (n < 12) return false
  if (/(\.\s?){4,}/.test(t)) return false // ".........  12" contents lines
  const terminators = (t.match(/[.!?](\s|$)/g) || []).length
  if (n >= 20 && terminators === 0) return false // labels strung together, no sentences
  const caps = (t.match(/\b[A-Z][a-z]+\b/g) || []).length
  if (n >= 20 && caps / n > 0.45 && terminators <= 1) return false // "Create Drawing View Reports Project Manager …"
  const digits = (t.match(/\d+(\.\d+)?/g) || []).length
  if (digits / n > 0.35) return false // table rows / numeric data
  return true
}
