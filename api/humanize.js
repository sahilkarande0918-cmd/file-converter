// POST /api/humanize  { paragraphs: string[], tone, strength } -> { paragraphs: string[], model }
// Rewrites paragraphs to read naturally human while keeping meaning, facts and structure.
// Uses Groq's free API; the key lives only in the GROQ_API_KEY environment variable.

// Free Groq models, best first. A bad reply is retried once before moving to the next model.
const MODELS = [...new Set([process.env.GROQ_MODEL || 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'])]
const MAX_CHARS = 14000
const MAX_PARAS = 40

const AVOID = 'delve, tapestry, testament, landscape, realm, navigate, crucial, pivotal, paramount, seamless, robust, leverage, utilize, foster, holistic, multifaceted, nuanced, intricate, underscore, showcase, harness, embark, unlock, elevate, cutting-edge, myriad, plethora, vibrant, meticulous, notably, invaluable, enhance, streamline, comprehensive, dynamic, transformative, groundbreaking, resonate, "shed light", "it is important to note", "it is worth noting", "in today\'s world", "plays a crucial role", "not only ... but also", "when it comes to", "in conclusion", "in summary", furthermore, moreover, additionally, ultimately, overall'

const TONES = {
  natural: 'Plain, warm, everyday prose. Contractions are welcome.',
  academic: 'Formal academic register suitable for an essay or paper: no slang, few contractions, but still the voice of a real student or researcher, not a template.',
  professional: 'Clear business/professional tone. Occasional contractions are fine.',
  casual: 'Relaxed and conversational, like a blog post or a message to a colleague.',
}

function systemPrompt(tone, strength) {
  return `You are a skilled human editor. You rewrite text so it reads as if a thoughtful person wrote it by hand, removing the patterns typical of AI-generated writing.

Hard rules (never break these):
- Keep the meaning, every fact, name, number, date, quotation, citation and technical term exactly.
- Keep the same language, point of view and tense. Do not add new information, opinions or examples.
- Return exactly one output paragraph for each input paragraph, in the same order. Never merge, split, drop or add paragraphs.
- If an input paragraph starts with a list marker or number (like "-", "1.", "a)"), keep that marker.
- Keep each paragraph within about 15% of its original length.

How to make it read human:
- Vary sentence length a lot. Mix a few very short sentences (3–8 words) with longer, flowing ones. Avoid a steady, even rhythm.
- Prefer plain, specific words over abstract or inflated ones. Never use: ${AVOID}.
- Don't open sentences with stock transitions. Connect ideas with simple words (and, but, so, also, still) or let them stand alone.
- Avoid em dashes, rule-of-three lists, and closing sentences that just restate the paragraph.
- Small natural touches are good: a short aside in parentheses, starting a sentence with "And" or "But", an occasional rhetorical question. No typos, no slang unless the tone allows it.
${strength === 'strong' ? '- This text still reads machine-written. Restructure more boldly: reorder clauses, break up long sentences, join choppy ones, switch between active and passive voice, and replace generic phrasing with concrete wording, while keeping every fact.\n' : ''}
Tone: ${TONES[tone] || TONES.natural}

Respond with JSON only: {"paragraphs": ["rewritten paragraph 1", "rewritten paragraph 2", ...]}`
}

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers })

async function callGroq(model, paragraphs, tone, strength, key) {
  const body = {
    model,
    temperature: strength === 'strong' ? 1 : 0.9,
    max_completion_tokens: 8192,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt(tone, strength) },
      { role: 'user', content: JSON.stringify({ paragraphs }) },
    ],
    ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
  }
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return r
}

export async function POST(request) {
  const key = process.env.GROQ_API_KEY
  if (!key) return json({ error: 'not_configured', message: 'The humanizer is not set up yet: add a GROQ_API_KEY environment variable in Vercel.' }, 503)

  let input
  try { input = await request.json() } catch { return json({ message: 'Invalid JSON body.' }, 400) }
  const { paragraphs, tone = 'natural', strength = 'normal' } = input || {}
  if (!Array.isArray(paragraphs) || !paragraphs.length || paragraphs.some((p) => typeof p !== 'string')) return json({ message: 'paragraphs must be a non-empty array of strings.' }, 400)
  if (paragraphs.length > MAX_PARAS || paragraphs.join('').length > MAX_CHARS) return json({ message: `Send at most ${MAX_PARAS} paragraphs / ${MAX_CHARS} characters per request.` }, 413)

  const errors = []
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await callGroq(model, paragraphs, tone, strength, key)
      if (r.status === 429) {
        const retry = r.headers.get('retry-after') || '10'
        return json({ message: 'Rate limited by the free AI tier.', retryAfter: +retry }, 429, { 'retry-after': retry })
      }
      if (!r.ok) { errors.push(`${model}: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`); break }
      const data = await r.json()
      try {
        const raw = (data.choices?.[0]?.message?.content || '{}').replace(/^\s*```(?:json)?|```\s*$/g, '')
        const out = JSON.parse(raw).paragraphs
        if (Array.isArray(out) && out.length === paragraphs.length && out.every((p) => typeof p === 'string' && p.trim())) return json({ paragraphs: out, model })
        errors.push(`${model}: returned ${Array.isArray(out) ? out.length : 'no'} paragraphs for ${paragraphs.length}`)
      } catch { errors.push(`${model}: reply was not valid JSON`) }
    }
  }
  const lastError = errors.join('; ')
  return json({ message: `Rewriting failed (${lastError}).` }, 502)
}
