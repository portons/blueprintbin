// Pipeline settings. Nothing secret lives here: keys arrive through `env`
// (process.env locally, Worker secrets on Cloudflare).
export const defaults = {
  // owner/name of the Blueprint Bin repository. Enables pull requests and the
  // suggest-a-repo issue feed. Empty means proposals stay in the local store.
  repo: '',
  branch: 'main',
  windowDays: 7,
  cooldownDays: 90,
  searches: [
    'topic:gamedev',
    'topic:game-engine',
    'topic:webgpu',
    'topic:wgpu',
    'topic:threejs game',
    'topic:bevy',
    'topic:godot',
    'topic:raylib',
    'topic:procedural-generation',
    'topic:shaders',
    'topic:physics-engine',
    'language:WGSL',
    'language:GLSL game',
    'language:HLSL',
  ],
  // What counts as proof that people noticed a repository. One is enough.
  // Curated lists and a maintainer's vouching always count.
  traction: { stars: 20, x: 50, hn: 30, reddit: 50 },
  // Owners whose repositories a maintainer vouches for as a whole, whatever
  // their stars. GitHub logins, any case.
  vouch: [],
  // Recent-search queries for the X feed. Used only when X_BEARER_TOKEN is set.
  xQueries: [
    '(gamedev OR "game engine" OR webgpu OR threejs OR "three.js") url:github.com -is:retweet',
    '(shader OR raymarching OR "procedural generation" OR bevy OR godot) url:github.com -is:retweet',
  ],
  awesome: [],
  // Any page or feed that links to repositories: newsletters, release notes,
  // mirrors. [{ name, url }]. New links since the last look become sightings.
  pages: [],
  subreddits: ['GraphicsProgramming', 'proceduralgeneration', 'gamedev'],
  follow: [],
  // Which upstream licenses the pipeline takes in: 'any', 'permissive', or a
  // list of SPDX ids such as ['MIT']. Reading is allowed either way; this is
  // for anyone who wants a catalog built only from, say, MIT sources.
  licenses: 'any',
  // Per-day ceilings. A stage that hits one leaves the rest for tomorrow.
  caps: { triage: 60, maps: 4, drafts: 5, tokens: 3000000 },
  thresholds: { notability: 6, verify: 0.8, overlap: 18 },
  // provider:model per stage, and for OpenAI @effort after the model to fix
  // its reasoning effort. A stage falls back to the next available provider
  // when its key is missing.
  models: {
    map: 'openai:gpt-6.2-sol@high',
    draft: 'openai:gpt-6.2-sol@high',
    verify: 'gemini:gemini-4-neon',
    brief: 'openai:gpt-6.2-sol@high',
    illustrate: 'openai:gpt-image-2.6-flare',
  },
}
const merge = (a, b) => {
  const out = { ...a }
  for (const [k, v] of Object.entries(b || {}))
    out[k] =
      v && typeof v === 'object' && !Array.isArray(v) ? merge(a[k] || {}, v) : v
  return out
}
// file: the parsed pipeline.config.json, if any. env wins over file.
export function configure(env = {}, file = {}) {
  const cfg = merge(defaults, file)
  if (env.BLUEPRINTBIN_REPO) cfg.repo = env.BLUEPRINTBIN_REPO
  for (const stage of Object.keys(cfg.models)) {
    const v = env['BLUEPRINTBIN_MODEL_' + stage.toUpperCase()]
    if (v) cfg.models[stage] = v
  }
  for (const cap of Object.keys(cfg.caps)) {
    const v = Number(env['BLUEPRINTBIN_CAP_' + cap.toUpperCase()])
    if (v > 0) cfg.caps[cap] = v
  }
  // BLUEPRINTBIN_PROVIDER=codex sends every text stage to one provider.
  cfg.force = env.BLUEPRINTBIN_PROVIDER || ''
  cfg.keys = {
    openai: env.OPENAI_API_KEY || '',
    gemini: env.GEMINI_API_KEY || '',
    github: env.BLUEPRINTBIN_GITHUB_TOKEN || env.GITHUB_TOKEN || '',
    x: env.X_BEARER_TOKEN || '',
    reddit:
      env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET
        ? env.REDDIT_CLIENT_ID + ':' + env.REDDIT_CLIENT_SECRET
        : '',
  }
  return cfg
}
