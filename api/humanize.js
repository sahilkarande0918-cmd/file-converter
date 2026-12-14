// POST /api/humanize  { paragraphs: string[], tone, strength, variants } -> { paragraphs: (string | string[])[], model }
// Rewrites paragraphs to read naturally human while keeping meaning, facts and structure.
// Uses Groq's free API; keys live only in GROQ_API_KEY / GROQ_API_KEY_2 (optional fallback) env vars.
// With variants > 1 each item is an array of alternative rewrites; the browser keeps the one its
// on-device detectors rate most human.

// Free Groq models, best first. Each has its own rate limit, so on 429 we rotate to the next one.
const MODELS = [...new Set([process.env.GROQ_MODEL || 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'])]
const MAX_CHARS = 14000
const MAX_PARAS = 40

const AVOID = 'delve, tapestry, testament, landscape, realm, navigate, crucial, pivotal, paramount, seamless, robust, leverage, utilize, foster, holistic, multifaceted, nuanced, intricate, underscore, showcase, harness, embark, unlock, elevate, cutting-edge, myriad, plethora, vibrant, meticulous, notably, invaluable, enhance, streamline, comprehensive, dynamic, transformative, groundbreaking, resonate, "shed light", "it is important to note", "it is worth noting", "in today\'s world", "plays a crucial role", "not only ... but also", "when it comes to", "in conclusion", "in summary", furthermore, moreover, additionally, ultimately, overall'

const TONES = {
  natural: 'Plain, warm, everyday prose. Contractions are welcome.',
  academic: 'Formal academic register suitable for an essay or paper: no slang, few contractions, but still the voice of a real student or researcher, not a template.',
  professional: 'Clear business/professional tone. Occasional contractions are fine.',
  casual: 'Relaxed and conversational, like a blog post or a message to a colleague.',
}

function systemPrompt(tone, strength, variants) {
  return `You are a skilled human writer. For each paragraph you get, first note its facts and claims to yourself, then write it again from those notes in your own words — do not follow the original's sentence order, structure or phrasing. The result should read as if a thoughtful person wrote it by hand.

Hard rules (never break these):
- Keep the meaning, every fact, name, number, date, quotation, citation and technical term exactly.
- Write numbers exactly as they appear in the input ("27%" stays "27%", "2024" stays "2024"); never round them or spell them out.
- Keep the same language, point of view and tense. Do not add new information, opinions or examples.
- Exactly one result for each input paragraph, in the same order. Never merge, split, drop or add paragraphs.
- If an input paragraph starts with a list marker or number (like "-", "1.", "a)"), keep that marker.
- Keep each paragraph within about 15% of its original length.

How to make it read human:
- Vary sentence length a lot: a few very short sentences (3–8 words) among longer, flowing ones. No steady rhythm.
- Prefer plain, specific words over abstract or inflated ones. Never use: ${AVOID}.
- Don't open sentences with stock transitions. Connect ideas with simple words (and, but, so, also, still) or let them stand alone.
- Avoid em dashes, rule-of-three lists, and closing sentences that just restate the paragraph.
- Small natural touches are good: a short aside in parentheses, starting a sentence with "And" or "But", an occasional rhetorical question. No typos, no slang unless the tone allows it.
${strength === 'strong' ? '- This text still reads machine-written. Be bolder: change the order ideas appear in, break up long sentences, join choppy ones, switch active/passive voice, and replace generic phrasing with concrete wording, while keeping every fact.\n' : ''}
Tone: ${TONES[tone] || TONES.natural}

${variants > 1
    ? `Write ${variants} clearly different versions of every paragraph (different structure and wording each time). Respond with JSON only: {"paragraphs": [["version 1", "version 2"${variants > 2 ? ', "version 3"' : ''}], ...]} — one array per input paragraph.`
    : 'Respond with JSON only: {"paragraphs": ["rewritten paragraph 1", "rewritten paragraph 2", ...]}'}`
}

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers })

function callGroq(model, paragraphs, tone, strength, variants, key) {
  return fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: strength === 'strong' ? 1.05 : 0.95,
      max_completion_tokens: 16384,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt(tone, strength, variants) },
        { role: 'user', content: JSON.stringify({ paragraphs }) },
      ],
      ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
    }),
  })
}

const valid = (out, n, variants) =>
  Array.isArray(out) && out.length === n &&
  out.every((p) => (variants > 1 ? Array.isArray(p) && p.length && p.every((v) => typeof v === 'string' && v.trim()) : typeof p === 'string' && p.trim()))

export async function POST(request) {
  // Each key has its own free quota: every model is tried with every key before moving on.
  const keys = [process.env.GROQ_API_KEY, process.env.GROQ_API_KEY_2].filter(Boolean)
  if (!keys.length) return json({ error: 'not_configured', message: 'The humanizer is not set up yet: add a GROQ_API_KEY environment variable in Vercel.' }, 503)

  let input
  try { input = await request.json() } catch { return json({ message: 'Invalid JSON body.' }, 400) }
  const { paragraphs, tone = 'natural', strength = 'normal' } = input || {}
  const variants = Math.max(1, Math.min(3, Math.round(+input?.variants || 1)))
  if (!Array.isArray(paragraphs) || !paragraphs.length || paragraphs.some((p) => typeof p !== 'string')) return json({ message: 'paragraphs must be a non-empty array of strings.' }, 400)
  if (paragraphs.length > MAX_PARAS || paragraphs.join('').length > MAX_CHARS) return json({ message: `Send at most ${MAX_PARAS} paragraphs / ${MAX_CHARS} characters per request.` }, 413)

  const errors = []
  let retryAfter = 0
  for (const model of MODELS) for (const [k, key] of keys.entries()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await callGroq(model, paragraphs, tone, strength, variants, key)
      if (r.status === 429) { retryAfter = Math.max(retryAfter, +(r.headers.get('retry-after') || 10)); errors.push(`${model} (key ${k + 1}): rate limited`); break }
      if (!r.ok) { errors.push(`${model}: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`); break }
      const data = await r.json()
      try {
        const raw = (data.choices?.[0]?.message?.content || '{}').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^\s*```(?:json)?|```\s*$/g, '')
        const out = JSON.parse(raw).paragraphs
        if (valid(out, paragraphs.length, variants)) return json({ paragraphs: out, model })
        errors.push(`${model}: returned the wrong number of paragraphs`)
      } catch { errors.push(`${model}: reply was not valid JSON`) }
    }
  }
  // Every model is rate limited: tell the browser how long to wait.
  if (errors.every((e) => e.endsWith('rate limited'))) {
    return json({ message: 'All free AI models are busy (rate limit).', retryAfter }, 429, { 'retry-after': String(retryAfter) })
  }
  return json({ message: `Rewriting failed (${errors.join('; ')}).` }, 502)
}
