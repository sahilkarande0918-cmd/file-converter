import { useMemo, useRef, useState } from 'react'
import ConvertAnimation from './ConvertAnimation.jsx'
import { Gauge, ParagraphBars, Rhythm, scoreColor } from './Charts.jsx'
import { download, ext, fmtSize } from '../lib/util.js'
import { wordDiff, styleMatch, similarity, wordCount, stylometry, lostFacts } from '../lib/aitext.js'

const ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.html,.htm,.rtf,image/*'
const TONES = [['natural', 'Natural'], ['academic', 'Academic'], ['professional', 'Professional'], ['casual', 'Casual']]
const SAMPLE = `The Role of Artificial Intelligence in Modern Education

In today's rapidly evolving digital landscape, artificial intelligence has emerged as a transformative force in education. It is important to note that AI-powered tools are not only enhancing personalized learning experiences but also streamlining administrative tasks for educators. Furthermore, these technologies foster a more inclusive environment by catering to diverse learning needs.

Moreover, AI plays a crucial role in providing real-time feedback to students. By leveraging sophisticated algorithms, adaptive learning platforms can identify knowledge gaps and tailor content accordingly. This holistic approach ensures that each learner receives the support they need to thrive in an increasingly competitive world.

In conclusion, the integration of artificial intelligence into education represents a paradigm shift that holds immense potential. By embracing these innovative solutions, institutions can unlock new opportunities for both teachers and students, ultimately paving the way for a brighter future.`

const pct = (p) => (p == null ? '—' : `${Math.round(p * 100)}%`)
const lib = () => import('../lib/aidetect.js')

function Progress({ run }) {
  if (!run) return null
  return <ConvertAnimation from={run.from} to={run.to} p={run.p} label={run.label} color="#a855f7" />
}

function useRunner() {
  const [run, setRun] = useState(null)
  const start = (from, to) => setRun({ from, to, p: 0, label: 'Starting…' })
  const progress = (p, label) => setRun((r) => r && { ...r, p: p == null ? r.p : Math.max(r.p, p), label: label || r.label })
  return { run, start, progress, stop: () => setRun(null) }
}

// ---------- document heatmap ----------
function Heatmap({ analysis, texts, focus }) {
  const [open, setOpen] = useState(null)
  return (
    <div className="heat">
      {analysis.detail.map((p, i) => {
        if (p.heading) return <h3 key={i} className="heat-h">{texts?.[i] ?? p.sentences[0].text}</h3>
        const s = analysis.paraScore[i]
        return (
          <div key={i} id={`para-${i}`} className={`heat-p${focus === i ? ' focus' : ''}`} style={{ '--c': scoreColor((s ?? 0) * 100) }}>
            <span className="heat-score" title="AI likelihood of this paragraph">{pct(s)}</span>
            <p>
              {p.sentences.map((t, k) => {
                const hot = (s ?? 0) >= 0.5
                const id = `${i}-${k}`
                return (
                  <span key={k}>
                    <span className={`sent${hot ? ' hot' : ''}${t.reasons.length ? ' tell' : ''}`} onClick={() => setOpen(open === id ? null : id)} title={t.reasons.join(', ')}>
                      {t.text}
                    </span>
                    {open === id && (t.reasons.length || hot) ? (
                      <span className="why">{hot ? 'In a passage the AI model flags. ' : ''}{t.reasons.length ? `AI-style signals: ${t.reasons.join(', ')}.` : ''}</span>
                    ) : null}{' '}
                  </span>
                )
              })}
            </p>
          </div>
        )
      })}
    </div>
  )
}

function Metrics({ st }) {
  const rows = [
    ['Words', st.words], ['Sentences', st.sentences], ['Avg. sentence', `${st.avgSentence} words`],
    ['Burstiness', st.burstiness, 'Variation in sentence length. Humans usually score 0.5+, AI text often under 0.4.'],
    ['Vocabulary variety', st.lexicalDiversity], ['AI-style phrases', st.aiPhrases],
    ['Reading grade', st.grade], ['Readability (Flesch)', st.flesch],
  ]
  return (
    <div className="metrics">
      {rows.map(([k, v, tip]) => <div key={k} title={tip}><b>{v}</b><span>{k}</span></div>)}
    </div>
  )
}

// ---------- report ----------
function reportHtml(name, a, h) {
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
  const rows = a.detail.map((p, i) => p.heading ? '' : `<tr><td>${i + 1}</td><td>${pct(a.paraScore[i])}</td>${h ? `<td>${pct(h.after.paraScore[i])}</td>` : ''}<td>${esc(p.sentences.map((s) => s.text).join(' ').slice(0, 160))}…</td></tr>`).join('')
  return `<!doctype html><meta charset="utf-8"><title>AI detection report — ${esc(name)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 16px;color:#111}h1{letter-spacing:-.03em}.k{display:flex;gap:12px;flex-wrap:wrap}.k div{border:1px solid #ddd;border-radius:12px;padding:12px 16px}.k b{font-size:26px;display:block}table{border-collapse:collapse;width:100%;margin-top:16px}td,th{border-bottom:1px solid #eee;padding:6px;text-align:left;vertical-align:top}small{color:#666}</style>
<h1>AI detection report</h1><p><b>${esc(name)}</b> · ${new Date().toLocaleString()} · File-Converter</p>
<div class="k"><div><b>${a.score}%</b>AI likelihood${h ? ' (before)' : ''}</div>${h ? `<div><b>${h.after.score}%</b>after humanizing</div>` : ''}<div><b>${a.styleScore}%</b>style signals</div><div><b>${a.words}</b>words analysed</div><div><b>${a.confidence}</b>confidence</div></div>
<p>Verdict: <b>${esc(a.verdict)}</b>. ${a.risks.map(esc).join(' ')}</p>
<p>Top AI-style phrases: ${a.tells.map(([t, n]) => `${esc(t)} ×${n}`).join(', ') || 'none'}</p>
<table><tr><th>#</th><th>AI</th>${h ? '<th>After</th>' : ''}<th>Paragraph</th></tr>${rows}</table>
<p><small>Scores come from an on-device RoBERTa classifier (TMR, RAID AUROC 99.3%) plus stylometric signals. No detector is perfect; treat this as evidence, not proof.</small></p>`
}

// ---------- detector + humanizer ----------
function Detector() {
  const [doc, setDoc] = useState(null)
  const [a, setA] = useState(null)
  const [h, setH] = useState(null)
  const [paste, setPaste] = useState('')
  const [tone, setTone] = useState('natural')
  const [view, setView] = useState('changes')
  const [err, setErr] = useState('')
  const [focus, setFocus] = useState(null)
  const [own, setOwn] = useState('')
  const [second, setSecond] = useState({}) // { before, after } from the standard detector
  const [edits, setEdits] = useState({}) // paragraph index -> your own edited text (edit mode)
  const [onlyFlagged, setOnlyFlagged] = useState(true)
  const input = useRef()
  const R = useRunner()

  async function analyzeDoc(getDoc, from) {
    setErr(''); setA(null); setH(null); setSecond({}); setEdits({})
    R.start(from, 'AI %')
    try {
      const L = await lib()
      const d = await getDoc(L)
      R.progress(0.05, `Read ${d.paragraphs.length} paragraphs`)
      const res = await L.analyze(d, R.progress)
      setDoc(d); setA(res)
      setTimeout(() => document.getElementById('ai-results')?.scrollIntoView({ behavior: 'smooth' }), 100)
    } catch (e) { console.error(e); setErr(e.message) } finally { R.stop() }
  }

  async function humanize() {
    setErr('')
    R.start('AI', 'Human')
    try {
      const L = await lib()
      const src = h ? withTexts(h.texts) : doc
      const res = await L.humanize(src, h ? h.after : a, { tone, rounds: 2 }, R.progress)
      const merged = finish(res.texts, res.after, { log: [...(h?.log || []), ...res.log.slice(h ? 1 : 0)], skipped: res.skipped })
      setH(merged); setView('changes'); setEdits({})
      setSecond({ before: second.before ?? res.second.before, after: res.second.after })
      setTimeout(() => document.getElementById('humanized')?.scrollIntoView({ behavior: 'smooth' }), 100)
    } catch (e) { console.error(e); setErr(e.message) } finally { R.stop() }
  }

  async function runSecond(hz = h) {
    R.start('2nd', 'AI %')
    try {
      const L = await lib()
      const before = second.before ?? await L.secondOpinion(doc.paragraphs, R.progress)
      const after = hz ? await L.secondOpinion(doc.paragraphs.map((p, i) => ({ ...p, text: hz.texts[i] })), R.progress) : null
      setSecond({ before, after })
    } catch (e) { setErr(e.message) } finally { R.stop() }
  }

  async function exportFiles(texts) {
    const L = await lib()
    for (const f of await L.exportDocument(doc, texts)) { download(f.blob, f.name); break }
  }

  const withTexts = (texts) => ({ ...doc, paragraphs: doc.paragraphs.map((p, i) => ({ ...p, text: texts[i] })) })
  const finish = (texts, after, extra) => ({
    ...extra, texts, after,
    changes: doc.paragraphs.map((p, i) => ({ i, before: p.text, after: texts[i], changed: p.text !== texts[i], lost: lostFacts(p.text, texts[i]) })),
  })

  // Edit mode: your own edits are what lower the robust detector — re-score after editing.
  async function recheck() {
    setErr('')
    R.start('Edit', 'AI %')
    try {
      const L = await lib()
      const texts = h.texts.map((t, i) => (edits[i] != null && edits[i].trim() ? edits[i].trim() : t))
      const after = await L.analyze(withTexts(texts), R.progress, [0.1, 0.8])
      const secondAfter = second.before != null ? await L.secondOpinion(withTexts(texts).paragraphs, (p, l) => R.progress(0.8 + p * 0.2, l)) : second.after
      setH(finish(texts, after, { log: [...h.log, { round: 'Your edits', score: after.score }], skipped: h.skipped }))
      setSecond((s) => ({ ...s, after: secondAfter }))
      setEdits({})
    } catch (e) { setErr(e.message) } finally { R.stop() }
  }

  const finalText = h ? doc.paragraphs.map((p, i) => h.texts[i]).join('\n\n') : ''
  const match = useMemo(() => (own.trim() && doc && wordCount(own) > 40 ? styleMatch(own, (h ? h.texts : doc.paragraphs.map((p) => p.text)).join('\n\n')) : null), [own, doc, h])

  return (
    <>
      <Progress run={R.run} />
      <div className="ai-input">
        <div className="drop" onClick={() => input.current.click()} onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; f && analyzeDoc((L) => L.extractDocument(f, R.progress), ext(f.name) || 'doc') }}>
          <input ref={input} type="file" hidden accept={ACCEPT} onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; f && analyzeDoc((L) => L.extractDocument(f, R.progress), ext(f.name) || 'doc') }} />
          <button type="button" className="btn-dark lg">Upload document</button>
          <p>PDF, Word, PowerPoint, text, HTML or a photo of a page</p>
        </div>
        <div className="paste">
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="…or paste your text here" rows={6} />
          <div className="row">
            <span className="hint">{wordCount(paste)} words</span>
            <button className="btn-ghost sm" onClick={() => setPaste(SAMPLE)}>Try a sample</button>
            <button className="btn-dark" disabled={wordCount(paste) < 20} onClick={() => analyzeDoc(async (L) => L.fromText(paste), 'TXT')}>Check text →</button>
          </div>
        </div>
      </div>
      {err && <p className="err">⚠ {err}</p>}

      {a && (
        <section id="ai-results" className="ai-results">
          <div className="ai-top">
            <Gauge value={a.score} label={a.verdict} />
            <div className="ai-summary">
              <h2>{a.verdict}</h2>
              <p className="hint">{doc.name} · {a.words} words of prose scored · confidence <b>{a.confidence}</b>{a.excluded > 0 && <> · {a.excluded} contents/label/table blocks not scored</>}</p>
              <div className="engines">
                <div><span>Robust detector <small>RoBERTa trained against paraphrasing · like Turnitin</small></span><b style={{ color: scoreColor(a.classifier) }}>{a.classifier}%</b></div>
                <div><span>Style signals <small>rhythm · vocabulary · transitions</small></span><b style={{ color: scoreColor(a.styleScore) }}>{a.styleScore}%</b></div>
                <div><span>Standard detector <small>second opinion · like most free checkers</small></span>{second.before != null ? <b style={{ color: scoreColor(second.before) }}>{second.before}%</b> : <button className="btn-ghost sm" onClick={() => runSecond()}>Run (120 MB once)</button>}</div>
                <div className={a.agree ? 'ok' : 'warn'}>{a.agree ? '✓ Detector and style signals agree' : '⚠ Detector and style signals disagree — read the highlighted parts yourself'}</div>
              </div>
              {a.risks.map((r) => <p key={r} className="risk">ⓘ {r}</p>)}
            </div>
          </div>

          <div className="ai-cards">
            <div className="ai-card">
              <h3>Where it looks AI</h3>
              <p className="hint">AI likelihood per paragraph — tap a bar to jump to it.</p>
              <ParagraphBars before={a.paraScore} onPick={(i) => { setFocus(i); document.getElementById(`para-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }} />
            </div>
            <div className="ai-card">
              <h3>Writing rhythm</h3>
              <p className="hint">Sentence lengths in order. Human writing zig-zags; AI text runs flat.</p>
              <Rhythm series={[a.style.sentenceLengths]} />
              <Metrics st={a.style} />
            </div>
            <div className="ai-card">
              <h3>AI-style phrases found</h3>
              {a.tells.length ? <div className="tells">{a.tells.map(([t, n]) => <span key={t}>{t} <b>×{n}</b></span>)}</div> : <p className="hint">None of the common AI phrases were found.</p>}
            </div>
          </div>

          <div className="ai-card">
            <h3>Your document, highlighted</h3>
            <p className="hint"><span className="lg-hot">Shaded</span> = in a passage the AI model flags · <span className="lg-tell">underlined</span> = contains AI-style phrasing. Tap a sentence to see why.</p>
            <Heatmap analysis={a} focus={focus} />
          </div>

          {!h && (
            <div className="ai-card humanize">
              <h3>Humanize it</h3>
              <p>Rewrites only the flagged paragraphs — headings, lists, numbers, names and citations stay as they are — then re-checks the score and repeats (up to 3 rounds) until it reads human.</p>
              <div className="chips">{TONES.map(([k, l]) => <button key={k} className={tone === k ? 'on' : ''} onClick={() => setTone(k)}>{l}</button>)}</div>
              <button className="btn-dark lg" onClick={humanize}>✨ Humanize & re-check</button>
              <p className="hint">Detection runs on your device. Humanizing sends the flagged paragraphs to Groq's AI to rewrite them; nothing is stored.</p>
            </div>
          )}

          {h && (
            <div id="humanized" className="ai-card">
              <h3>Before → after</h3>
              <div className="ba">
                <Gauge value={a.score} label="Before" size={140} />
                <div className="ba-arrow">→<b>{a.score > h.after.score ? `−${a.score - h.after.score} pts` : 'no change'}</b></div>
                <Gauge value={h.after.score} label="After" size={140} />
              </div>
              <div className="rounds">{h.log.map((r, k) => <span key={k}>{typeof r.round === 'string' ? r.round : r.round ? `Round ${k}` : 'Original'} <b style={{ color: scoreColor(r.score) }}>{r.score}%</b></span>)}</div>
              <table className="ba-table">
                <thead><tr><th>Engine</th><th>Before</th><th>After</th></tr></thead>
                <tbody>
                  <tr><td>Robust detector <small>(Turnitin-class)</small></td><td>{a.score}%</td><td style={{ color: scoreColor(h.after.score) }}>{h.after.score}%</td></tr>
                  <tr><td>Standard detector <small>(most free sites)</small></td><td>{second.before ?? '—'}{second.before != null && '%'}</td>
                    <td>{second.after != null ? <b style={{ color: scoreColor(second.after) }}>{second.after}%</b> : <button className="btn-ghost sm" onClick={() => runSecond(h)}>Check</button>}</td></tr>
                  <tr><td>Style signals</td><td>{a.styleScore}%</td><td style={{ color: scoreColor(h.after.styleScore) }}>{h.after.styleScore}%</td></tr>
                </tbody>
              </table>
              {h.after.score >= 50 && (
                <p className="risk">ⓘ The robust detector still recognises this as AI-written. It was trained against exactly this kind of rewriting, and so are Turnitin-class tools. Standard detectors usually drop a lot. To pass strict checks, add your own ideas, examples and edits — that also makes the writing genuinely yours. <button className="btn-text" onClick={() => setView('edit')}>Open edit mode →</button></p>
              )}
              <ParagraphBars before={a.paraScore} after={h.after.paraScore} />
              <p className="hint">{h.changes.filter((c) => c.changed).length} of {h.changes.length} paragraphs rewritten · structure kept: {doc.paragraphs.length} paragraphs in, {h.texts.length} out.</p>
              {h.skipped > 0 && (
                <p className="risk">⚠ {h.skipped} flagged paragraph{h.skipped > 1 ? 's' : ''} couldn't be rewritten because the free AI quota was used up. Press “Humanize again” in a few minutes to continue from here.</p>
              )}
              {h.changes.some((c) => c.lost.length) && (
                <p className="risk">⚠ Check these facts — they changed in a rewrite: {h.changes.flatMap((c) => c.lost.map((f) => `“${f}” (¶${c.i + 1})`)).join(', ')}</p>
              )}
              <div className="row left">
                <div className="chips">
                  <button className={view === 'changes' ? 'on' : ''} onClick={() => setView('changes')}>What changed</button>
                  <button className={view === 'final' ? 'on' : ''} onClick={() => setView('final')}>Final text</button>
                  <button className={view === 'heat' ? 'on' : ''} onClick={() => setView('heat')}>New heatmap</button>
                  <button className={view === 'edit' ? 'on' : ''} onClick={() => setView('edit')}>✏️ Edit & re-check</button>
                </div>
              </div>
              {view === 'changes' && (
                <div className="diff">
                  {h.changes.map((c) => doc.paragraphs[c.i].heading ? <h4 key={c.i}>{c.after}</h4> : (
                    <p key={c.i} className={c.changed ? '' : 'same'}>
                      {c.changed ? wordDiff(c.before, c.after).map(([t, s], k) => t === '=' ? s : <span key={k} className={t === '+' ? 'ins' : 'del'}>{s}</span>) : c.after}
                    </p>
                  ))}
                </div>
              )}
              {view === 'final' && <div className="final">{h.texts.map((t, i) => doc.paragraphs[i].heading ? <h4 key={i}>{t}</h4> : <p key={i}>{t}</p>)}</div>}
              {view === 'heat' && <Heatmap analysis={h.after} texts={h.texts} />}
              {view === 'edit' && (
                <div className="edit-mode">
                  <p className="hint">AI rewriting can't fool a robust detector, but <b>your own edits can</b>. Rework the red paragraphs in your words — add a detail, an example, your opinion — then re-check. The score updates in seconds.</p>
                  <label className="opt check"><input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> <span>Show only paragraphs still flagged (50%+)</span></label>
                  <div className="edit-list">
                    {doc.paragraphs.map((p, i) => {
                      const sc = h.after.paraScore[i]
                      if (p.heading || sc == null || (onlyFlagged && sc < 0.5)) return null
                      return (
                        <div key={i} className="edit-p" style={{ '--c': scoreColor(sc * 100) }}>
                          <span className="heat-score">¶{i + 1} · {pct(sc)}</span>
                          <textarea rows={Math.min(10, Math.max(3, Math.ceil(h.texts[i].length / 90)))} value={edits[i] ?? h.texts[i]} onChange={(e) => setEdits((d) => ({ ...d, [i]: e.target.value }))} />
                        </div>
                      )
                    })}
                  </div>
                  <div className="row">
                    <span className="hint">{Object.keys(edits).length} paragraph{Object.keys(edits).length === 1 ? '' : 's'} edited</span>
                    <button className="btn-dark" disabled={!Object.keys(edits).length} onClick={recheck}>Re-check my edits →</button>
                  </div>
                </div>
              )}
              <div className="row">
                <button className="btn-dark" onClick={() => exportFiles(h.texts)}>Download {doc.kind === 'docx' ? 'Word file (same formatting)' : doc.kind === 'md' ? '.md' : 'Word file'}</button>
                <button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(finalText)}>Copy text</button>
                <button className="btn-ghost" onClick={humanize}>Humanize again</button>
              </div>
            </div>
          )}

          <div className="ai-cards">
            <div className="ai-card">
              <h3>Is this my writing?</h3>
              <p className="hint">Paste 150+ words you wrote yourself (an old essay, an email). We compare writing habits — sentence rhythm, vocabulary, punctuation — to show whether this document sounds like you. Handy evidence if you're ever falsely flagged.</p>
              <textarea rows={4} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Paste a sample of your own writing…" />
              {match != null && <p className="match">Style match: <b style={{ color: match >= 70 ? '#22a35a' : match >= 50 ? '#f59e0b' : '#e5322d' }}>{match}%</b> {wordCount(own) < 150 && <span className="hint">(add more text for a reliable result)</span>}</p>}
            </div>
            <div className="ai-card">
              <h3>Report</h3>
              <p className="hint">Download a shareable report with scores, flagged paragraphs and the before/after.</p>
              <button className="btn-dark" onClick={() => download(new Blob([reportHtml(doc.name, a, h)], { type: 'text/html' }), 'ai-detection-report.html')}>Download report</button>
            </div>
          </div>
        </section>
      )}
    </>
  )
}

// ---------- cross-document similarity ----------
function Compare() {
  const [docs, setDocs] = useState([])
  const [err, setErr] = useState('')
  const R = useRunner()
  const input = useRef()
  async function add(files) {
    setErr('')
    R.start('DOC', 'MATCH')
    try {
      const L = await lib()
      const out = []
      for (const [i, f] of [...files].entries()) {
        R.progress(i / files.length, `Reading ${f.name}`)
        const d = await L.extractDocument(f)
        out.push({ name: f.name, size: f.size, text: d.paragraphs.map((p) => p.text).join('\n\n') })
      }
      setDocs((d) => [...d, ...out])
    } catch (e) { setErr(e.message) } finally { R.stop() }
  }
  const pairs = []
  for (let i = 0; i < docs.length; i++) for (let j = i + 1; j < docs.length; j++) pairs.push({ i, j, ...similarity(docs[i].text, docs[j].text), style: styleMatch(docs[i].text, docs[j].text) })
  pairs.sort((x, y) => y.coverageA - x.coverageA)
  return (
    <>
      <Progress run={R.run} />
      <div className="drop" onClick={() => input.current.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files) }}>
        <input ref={input} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        <button type="button" className="btn-dark lg">{docs.length ? '+ Add more documents' : 'Select 2 or more documents'}</button>
        <p>Finds copied passages between essays, assignments or reports — all on your device.</p>
      </div>
      {err && <p className="err">⚠ {err}</p>}
      {docs.length > 0 && (
        <ul className="files">
          {docs.map((d, i) => (
            <li key={i}><span className="res-ext">{ext(d.name).toUpperCase() || 'TXT'}</span><span className="res-name">{d.name}<small>{fmtSize(d.size)} · {wordCount(d.text)} words · {stylometry(d.text).style}% AI-style</small></span>
              <button className="x" aria-label={`Remove ${d.name}`} onClick={() => setDocs((a) => a.filter((_, k) => k !== i))}>×</button></li>
          ))}
        </ul>
      )}
      {pairs.map((p) => (
        <div key={`${p.i}-${p.j}`} className="ai-card pair">
          <div className="pair-head">
            <span><b>{docs[p.i].name}</b> ↔ <b>{docs[p.j].name}</b></span>
            <b className="pair-pct" style={{ color: scoreColor(p.coverageA * 100) }}>{Math.round(p.coverageA * 100)}% overlap</b>
          </div>
          <p className="hint">{p.passages.length} copied passage{p.passages.length === 1 ? '' : 's'} · writing-style similarity {p.style}%</p>
          {p.passages.map((s, k) => <blockquote key={k}>“{s}”</blockquote>)}
        </div>
      ))}
      {docs.length === 1 && <p className="hint center">Add at least one more document to compare.</p>}
    </>
  )
}

export default function AiChecker() {
  const [tab, setTab] = useState('detect')
  return (
    <>
      <section className="tool-head">
        <span className="badge" style={{ '--c': '#a855f7', width: 56, height: 56, fontSize: 16 }}>AI</span>
        <h1>AI Detector & Humanizer</h1>
        <p>See how much of a document reads as AI-written, exactly which parts and why — then humanize it without changing its structure and watch the score drop.</p>
      </section>
      <div className="ws wide">
        <div className="tabs center-tabs">
          <button className={tab === 'detect' ? 'on' : ''} onClick={() => setTab('detect')}>AI detector & humanizer</button>
          <button className={tab === 'compare' ? 'on' : ''} onClick={() => setTab('compare')}>Compare documents (plagiarism)</button>
        </div>
        {tab === 'detect' ? <Detector /> : <Compare />}
      </div>
    </>
  )
}
