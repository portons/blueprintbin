// Builds the published site into dist/: the same interface as the local app,
// as static files, sized for a fast first visit.
//
//   index.json          goals, techniques, packs and a light line per guide
//   guides/<id>.json    one guide's full text, fetched when it is opened
//   thumbs/<id>.webp    pictures at card size
//   icons.js            only the icons the interface draws
//   catalog.json        the whole catalog, for the pipeline
//
//   PARTSBIN_REPO=owner/name PARTSBIN_API=/api node scripts/build-site.mjs
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import {
  root,
  catalogFile,
  siteConfig,
  library,
  picture,
} from '../lib/catalog.mjs'
import { interfaceIcons } from '../lib/icons.mjs'
const out = path.join(root, 'dist')
fs.rmSync(out, { recursive: true, force: true })
for (const d of ['thumbs', 'guides'])
  fs.mkdirSync(path.join(out, d), { recursive: true })
const copy = (from, to) =>
  fs.copyFileSync(path.join(root, from), path.join(out, to))
copy('public/ui.js', 'ui.js')
copy('public/style.css', 'style.css')
copy('lib/format.mjs', 'format.mjs')
copy(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'inter.woff2',
)
copy(
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'display.woff2',
)
fs.writeFileSync(path.join(out, 'icons.js'), interfaceIcons())
// The page asks for its data while the script is still being read.
fs.writeFileSync(
  path.join(out, 'index.html'),
  fs
    .readFileSync(path.join(root, 'public/index.html'), 'utf8')
    .replace(
      '<link rel="stylesheet"',
      '<link rel="preload" href="/index.json" as="fetch" crossorigin />\n    <link rel="modulepreload" href="/format.mjs" />\n    <link rel="stylesheet"',
    ),
)
const catalog = catalogFile()
library()
let pictures = 0
for (const s of catalog.specs)
  if (s.thumb) {
    await sharp(picture(s.id))
      .resize({ width: 640 })
      .webp({ quality: 72 })
      .toFile(path.join(out, 'thumbs', s.id + '.webp'))
    pictures++
  }
fs.writeFileSync(path.join(out, 'catalog.json'), JSON.stringify(catalog))
const sentence = (t) =>
  (String(t || '').match(/^.*?[.!?](?=\s|$)/)?.[0] || String(t || '')).trim()
// What a card, a ranked row and a search need. Nothing more.
const light = (s) => ({
  id: s.id,
  technique: s.technique,
  variant: s.variant,
  title: s.title,
  category: s.category,
  goal: s.goal,
  repo: s.repo,
  sha: s.sha,
  tech: s.tech,
  license: s.license,
  origin: s.origin,
  status: s.status,
  verified_at: s.verified_at,
  summary: s.summary,
  gist: sentence(s.differs || s.summary),
  thumb: s.thumb ? 'webp' : null,
  upstream: s.upstream,
  // Shown in place of a picture when a guide has none.
  ...(s.thumb ? {} : { files: s.files.slice(0, 6) }),
})
fs.writeFileSync(
  path.join(out, 'index.json'),
  JSON.stringify({
    goals: catalog.goals,
    techniques: catalog.techniques,
    packs: catalog.packs,
    specs: catalog.specs.map(light),
  }),
)
for (const s of catalog.specs)
  fs.writeFileSync(
    path.join(out, 'guides', s.id + '.json'),
    JSON.stringify({ ...s, thumb: s.thumb ? 'webp' : null }),
  )
fs.writeFileSync(
  path.join(out, 'config.js'),
  'window.PARTSBIN = ' +
    JSON.stringify(siteConfig(true, process.env.PARTSBIN_API ?? '/api')),
)
// Cited lines are read straight from GitHub at the pinned revision.
fs.writeFileSync(
  path.join(out, '_headers'),
  [
    '/*',
    '  X-Content-Type-Options: nosniff',
    "  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://raw.githubusercontent.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    '/thumbs/*',
    '  Cache-Control: public, max-age=604800',
    '/*.woff2',
    '  Cache-Control: public, max-age=2592000',
    '',
  ].join('\n'),
)
const kb = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0)
console.log(
  'dist/ ready: ' +
    catalog.techniques.length +
    ' techniques, ' +
    catalog.specs.length +
    ' guides, ' +
    pictures +
    ' pictures · index ' +
    kb('index.json') +
    ' KB, icons ' +
    kb('icons.js') +
    ' KB',
)
