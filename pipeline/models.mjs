// Model calls for the pipeline's text stages and its illustrations.
// Every text call returns JSON that matches a schema, and its token use is
// booked against the day's budget in the ledger.
import { day, update } from './store.mjs'
export class BudgetError extends Error {}
const fallback = {
  openai: 'gpt-6.2-sol@high',
  gemini: 'gemini-4-neon',
  claude: 'claude-sonnet-5-6',
}
const timeout = () => AbortSignal.timeout(420000)
const split = (s) => {
  const i = String(s).indexOf(':')
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]
}
// Gemini's schema dialect has no additionalProperties.
const loose = (s) =>
  Array.isArray(s)
    ? s.map(loose)
    : s && typeof s === 'object'
      ? Object.fromEntries(
          Object.entries(s)
            .filter(([k]) => k !== 'additionalProperties')
            .map(([k, v]) => [k, loose(v)]),
        )
      : s
async function fail(provider, r) {
  let detail = ''
  try {
    const j = await r.json()
    detail = j.error?.message || JSON.stringify(j).slice(0, 300)
  } catch {
    // no body
  }
  const message = provider + ' ' + r.status + (detail ? ': ' + detail : '')
  // Out of credit or over a rate limit says nothing about the work in hand:
  // the run stops and everything stays queued.
  const e = r.status === 429 ? new BudgetError(message) : Error(message)
  e.status = r.status
  throw e
}
async function openai({ key, fetch, model, system, input, schema, name }) {
  // 'gpt-6.2-sol@high' is that model at a fixed reasoning effort. With no
  // effort named, the model uses its own default.
  const [id, effort] = model.split('@')
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    signal: timeout(),
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: id,
      ...(effort && { reasoning: { effort } }),
      // No prompt is sent twice, and a cache write costs a quarter more than
      // plain input. Explicit mode with no breakpoint writes none.
      prompt_cache_options: { mode: 'explicit' },
      input: [
        { role: 'system', content: system },
        { role: 'user', content: input },
      ],
      text: { format: { type: 'json_schema', name, strict: true, schema } },
    }),
  })
  if (!r.ok) await fail('OpenAI', r)
  const j = await r.json()
  const part = j.output
    ?.filter((o) => o.type === 'message')
    .flatMap((o) => o.content || [])
  const refusal = part?.find((c) => c.type === 'refusal')
  if (refusal) throw Error('OpenAI refused: ' + refusal.refusal)
  if (j.status !== 'completed')
    throw Error(
      'OpenAI response ' +
        j.status +
        (j.incomplete_details?.reason
          ? ' (' + j.incomplete_details.reason + ')'
          : ''),
    )
  return {
    text: part
      .filter((c) => c.type === 'output_text')
      .map((c) => c.text)
      .join(''),
    usage: {
      in: j.usage?.input_tokens || 0,
      out: j.usage?.output_tokens || 0,
    },
  }
}
const geminiUrl = (model) =>
  'https://generativelanguage.googleapis.com/v1beta/models/' +
  encodeURIComponent(model) +
  ':generateContent'
async function gemini({ key, fetch, model, system, input, schema }) {
  const r = await fetch(geminiUrl(model), {
    method: 'POST',
    signal: timeout(),
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: input }] }],
      generationConfig: {
        responseFormat: {
          text: { mimeType: 'APPLICATION_JSON', schema: loose(schema) },
        },
      },
    }),
  })
  if (!r.ok) await fail('Gemini', r)
  const j = await r.json()
  const c = j.candidates?.[0]
  const text = (c?.content?.parts || []).map((p) => p.text || '').join('')
  if (!text)
    throw Error(
      'Gemini returned no text (' +
        (c?.finishReason || j.promptFeedback?.blockReason || 'empty') +
        ')',
    )
  return {
    text,
    usage: {
      in: j.usageMetadata?.promptTokenCount || 0,
      out:
        (j.usageMetadata?.candidatesTokenCount || 0) +
        (j.usageMetadata?.thoughtsTokenCount || 0),
    },
  }
}
const builtin = { openai, gemini }
// With earlier pictures attached, the model is asked for their look and
// nothing else. Left to itself it redraws one of their subjects.
const look =
  'The attached pictures are earlier thumbnails from the same series. Take only their look from them: palette, lighting, materials and the weight of the overlay lines. Draw a new scene for the subject described above, and reuse none of their subjects or layouts.'
// Left on automatic, the same request came back at two different qualities.
async function openaiImage({ key, fetch, model, prompt, references }) {
  const r = await fetch(
    'https://api.openai.com/v1/images/' +
      (references.length ? 'edits' : 'generations'),
    {
      method: 'POST',
      signal: timeout(),
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        prompt: references.length ? prompt + '\n\n' + look : prompt,
        ...(references.length && {
          images: references.map((p) => ({
            image_url: 'data:' + p.mime + ';base64,' + p.base64,
          })),
        }),
        size: '1536x864',
        quality: 'medium',
        output_format: 'jpeg',
      }),
    },
  )
  if (!r.ok) await fail('OpenAI', r)
  const j = await r.json()
  const base64 = j.data?.[0]?.b64_json
  if (!base64) throw Error('OpenAI returned no image.')
  return {
    base64,
    mime: 'image/jpeg',
    usage: { in: j.usage?.input_tokens || 0, out: j.usage?.output_tokens || 0 },
  }
}
// Gemini draws from the words alone.
async function geminiImage({ key, fetch, model, prompt }) {
  const r = await fetch(geminiUrl(model), {
    method: 'POST',
    signal: timeout(),
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: { aspectRatio: '16:9', imageSize: '1K' },
      },
    }),
  })
  if (!r.ok) await fail('Gemini', r)
  const j = await r.json()
  const part = (j.candidates?.[0]?.content?.parts || []).find(
    (p) => p.inlineData?.data,
  )
  if (!part) throw Error('Gemini returned no image.')
  return {
    base64: part.inlineData.data,
    mime: part.inlineData.mimeType,
    usage: {
      in: j.usageMetadata?.promptTokenCount || 0,
      out: j.usageMetadata?.candidatesTokenCount || 0,
    },
  }
}
const painters = { openai: openaiImage, gemini: geminiImage }
const keyName = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY' }
const unpainted = (provider) =>
  Error(
    painters[provider]
      ? 'Illustrations need ' + keyName[provider] + '.'
      : 'No picture model is known for ' + provider + '.',
  )
// ctx.providers adds runtime-specific ones, such as the local Codex CLI:
//   { codex: async ({ system, input, schema, model }) => ({ text, usage? }) }
export function models(ctx) {
  const { cfg, store, fetch = globalThis.fetch, providers = {} } = ctx
  const has = (p) => !!providers[p] || !!cfg.keys[p]
  function pick(stage) {
    const [wanted, model] = split(cfg.models[stage])
    if (cfg.force && stage !== 'illustrate') {
      if (!has(cfg.force))
        throw Error('Provider ' + cfg.force + ' is not set up.')
      return {
        provider: cfg.force,
        model: cfg.force === wanted ? model : fallback[cfg.force] || '',
      }
    }
    if (has(wanted)) return { provider: wanted, model }
    if (stage !== 'illustrate')
      for (const p of ['openai', 'gemini', ...Object.keys(providers)])
        if (has(p)) return { provider: p, model: fallback[p] || '' }
    throw stage === 'illustrate'
      ? unpainted(wanted)
      : Error(
          'No model provider is set up for the ' +
            stage +
            ' stage. Set OPENAI_API_KEY or GEMINI_API_KEY.',
        )
  }
  async function spend(stage, provider, model, usage, estimated) {
    await update(
      store,
      'budget/' + day(ctx.now()),
      (b) => {
        b.tokens = (b.tokens || 0) + usage.in + usage.out
        b.calls = (b.calls || 0) + 1
        const id = stage + ' · ' + provider + (model ? ':' + model : '')
        const row = (b.by[id] ||= { in: 0, out: 0, calls: 0 })
        row.in += usage.in
        row.out += usage.out
        row.calls++
        if (estimated) row.estimated = true
      },
      { tokens: 0, calls: 0, by: {} },
    )
  }
  return {
    pick,
    // { system, input, schema, name } → { json, usage, provider, model }
    async call(stage, request) {
      const used = (await store.get('budget/' + day(ctx.now())))?.tokens || 0
      if (used >= cfg.caps.tokens)
        throw new BudgetError(
          'Daily token cap reached (' + used + ' of ' + cfg.caps.tokens + ').',
        )
      const { provider, model } = pick(stage)
      const run = providers[provider] || builtin[provider]
      const out = await run({
        ...request,
        key: cfg.keys[provider],
        fetch,
        model,
      })
      const usage = out.usage || {
        in: Math.ceil((request.system.length + request.input.length) / 4),
        out: Math.ceil(out.text.length / 4),
      }
      await spend(stage, provider, model, usage, !out.usage)
      let json
      try {
        json = JSON.parse(
          out.text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ''),
        )
      } catch {
        throw Error(provider + ' returned text that is not JSON.')
      }
      return { json, usage, provider, model }
    },
    canIllustrate: () => {
      const [provider] = split(cfg.models.illustrate)
      return !!painters[provider] && !!cfg.keys[provider]
    },
    // One 16:9 picture as base64. references: earlier pictures whose look
    // the new one should share, as [{ mime, base64 }].
    async image(prompt, references = []) {
      const [provider, model] = split(cfg.models.illustrate)
      if (!painters[provider] || !cfg.keys[provider]) throw unpainted(provider)
      const { usage, ...picture } = await painters[provider]({
        key: cfg.keys[provider],
        fetch,
        model,
        prompt,
        references,
      })
      await spend('illustrate', provider, model, usage, false)
      return picture
    },
    // Which model ids each key can actually reach. Used by `pipeline doctor`.
    async reach() {
      const out = {}
      if (cfg.keys.openai) {
        const r = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: 'Bearer ' + cfg.keys.openai },
          signal: AbortSignal.timeout(20000),
        })
        out.openai = r.ok
          ? (await r.json()).data.map((m) => m.id)
          : 'HTTP ' + r.status
      }
      if (cfg.keys.gemini) {
        const r = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
          {
            headers: { 'x-goog-api-key': cfg.keys.gemini },
            signal: AbortSignal.timeout(20000),
          },
        )
        out.gemini = r.ok
          ? (await r.json()).models.map((m) => m.name.replace('models/', ''))
          : 'HTTP ' + r.status
      }
      return out
    },
  }
}
