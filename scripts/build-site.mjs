// Builds the published site into dist/: the same interface as the local app,
// as static files, sized for a fast first visit.
//
//   index.json          goals, techniques, packs and a light line per guide
//   guides/<id>.json    one guide's full text, fetched when it is opened
//   thumbs/<id>.webp    pictures at card size
//   by/<login>.html     a creator's page, with its own share card
//   by/<login>.jpg      the picture on that card, made of the creator's guide pictures
//   icons.js            only the icons the interface draws
//   social.png          the picture shown when a link to the site is shared
//   docs.json           the Docs pages, fetched when Docs is opened
//   docs/<page>.md      the same pages as Markdown, and llms.txt, for agents
//   changelog.json      everything added and removed, fetched when Changelog is opened
//   changelog.md        the same list as Markdown, for agents
//   catalog.json        the whole catalog, for the pipeline
//
//   BLUEPRINTBIN_REPO=owner/name BLUEPRINTBIN_API=/api node scripts/build-site.mjs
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
import { docsFile, plain, llms } from '../lib/docs.mjs'
import { changelog, plain as changes } from '../lib/changelog.mjs'
const out = path.join(root, 'dist')
fs.rmSync(out, { recursive: true, force: true })
for (const d of ['thumbs', 'guides', 'docs', 'by'])
  fs.mkdirSync(path.join(out, d), { recursive: true })
const copy = (from, to) =>
  fs.copyFileSync(path.join(root, from), path.join(out, to))
copy('public/ui.js', 'ui.js')
copy('public/docs.js', 'docs.js')
copy('public/changelog.js', 'changelog.js')
copy('public/crew.js', 'crew.js')
copy('public/find.js', 'find.js')
copy('public/morph.js', 'morph.js')
copy('public/style.css', 'style.css')
for (const f of [
  'icon.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'manifest.webmanifest',
  'social.png',
])
  copy('public/' + f, f)
copy('lib/format.mjs', 'format.mjs')
// The in-chat cards the MCP endpoint hands to a host that can draw them.
copy('lib/mcp-app.html', 'mcp-app.html')
copy(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'inter.woff2',
)
copy(
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'display.woff2',
)
fs.writeFileSync(path.join(out, 'icons.js'), interfaceIcons())
const config = siteConfig(true, process.env.BLUEPRINTBIN_API ?? '/api')
const page = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')
// What a chat app or a social network shows for a link to the site. They
// take the picture only from a full address, so a build that does not know
// its own address leaves the card out.
const attr = (v) =>
  String(v)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
const card = (
  site,
  {
    title = page.match(/<title>(.*?)<\/title>/)[1],
    text = page.match(/name="description"\s+content="([^"]+)"/)[1],
    address = '/',
    image = '/social.png',
    alt = 'Blueprint Bin: blueprints for game tech, with four of its guide pictures.',
  } = {},
) =>
  [
    ['og:type', 'website'],
    ['og:site_name', 'Blueprint Bin'],
    ['og:title', attr(title)],
    ['og:description', attr(text)],
    ['og:url', site + address],
    ['og:image', site + image],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
    ['og:image:alt', attr(alt)],
  ]
    .map(([k, v]) => `<meta property="${k}" content="${v}" />\n    `)
    .join('') +
  '<meta name="twitter:card" content="summary_large_image" />\n    '
// The page asks for its data while the script is still being read.
const document = (html, about) =>
  html.replace(
    '<link rel="stylesheet"',
    (config.site ? card(config.site, about) : '') +
      '<link rel="preload" href="/index.json" as="fetch" crossorigin />\n    <link rel="modulepreload" href="/format.mjs" />\n    <link rel="stylesheet"',
  )
fs.writeFileSync(path.join(out, 'index.html'), document(page))
const catalog = catalogFile()
library()
// A creator's page is the same document under its own name, so that a link
// to it shows the creator's name and guide pictures when it is shared.
const creators = new Map()
for (const s of catalog.specs) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(s.repo || '')) continue
  const name = s.repo.split('/')[0]
  const c = creators.get(name.toLowerCase()) || { name, guides: [] }
  c.guides.push(s)
  creators.set(name.toLowerCase(), c)
}
// Up to four of the creator's pictures, no two from one repository while
// there are others to show, side by side on the site's dark ground.
async function collage(guides, file) {
  const seen = new Set()
  const drawn = guides.filter((s) => s.thumb)
  const first = drawn.filter((s) => !seen.has(s.repo) && seen.add(s.repo))
  const shots = [...first, ...drawn.filter((s) => !first.includes(s))]
    .slice(0, drawn.length === 3 ? 2 : 4)
    .map((s) => picture(s.id))
  if (!shots.length) return false
  const W = 1200,
    H = 630,
    gap = 12
  const cols = shots.length === 1 ? 1 : 2,
    rows = shots.length > 2 ? 2 : 1
  const w = Math.floor((W - gap * (cols + 1)) / cols),
    h = Math.floor((H - gap * (rows + 1)) / rows)
  const tiles = await Promise.all(
    shots.map(async (f, i) => ({
      input: await sharp(f).resize(w, h, { fit: 'cover' }).toBuffer(),
      left: gap + (i % cols) * (w + gap),
      top: gap + Math.floor(i / cols) * (h + gap),
    })),
  )
  await sharp({
    create: { width: W, height: H, channels: 3, background: '#0b0e10' },
  })
    .composite(tiles)
    .jpeg({ quality: 84 })
    .toFile(file)
  return true
}
for (const [id, c] of creators) {
  const count = c.guides.length + (c.guides.length === 1 ? ' guide' : ' guides')
  const topics = [...new Set(c.guides.map((s) => s.title.toLowerCase()))]
  const title = 'Guides to ' + c.name + '’s code · Blueprint Bin'
  const text =
    count +
    ' to ' +
    c.name +
    '’s open-source game tech: ' +
    topics.slice(0, 5).join(', ') +
    (topics.length > 5 ? ' and more' : '') +
    '. Each explains how the technique works, so you can build your own.'
  const drawn = await collage(c.guides, path.join(out, 'by', id + '.jpg'))
  fs.writeFileSync(
    path.join(out, 'by', id + '.html'),
    document(
      page
        .replace(/<title>.*?<\/title>/, '<title>' + attr(title) + '</title>')
        .replace(
          /(name="description"\s+content=")[^"]+"/,
          (_, head) => head + attr(text) + '"',
        ),
      {
        title,
        text,
        address: '/by/' + id,
        ...(drawn
          ? {
              image: '/by/' + id + '.jpg',
              alt: 'Pictures from the guides to ' + c.name + '’s code.',
            }
          : {}),
      },
    ),
  )
}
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
  checked: s.checked,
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
  'window.BLUEPRINTBIN = ' + JSON.stringify(config),
)
// The docs: one file for the page, and the same pages as Markdown and
// llms.txt for an agent that reads a site before it connects.
const docs = docsFile()
const where = { site: config.site || 'https://<site>', repo: config.repo }
fs.writeFileSync(path.join(out, 'docs.json'), JSON.stringify(docs))
for (const page of docs.pages)
  fs.writeFileSync(path.join(out, 'docs', page.id + '.md'), plain(page, where))
fs.writeFileSync(
  path.join(out, 'llms.txt'),
  llms(
    where,
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
      .description,
  ),
)
// The changelog. Its catalog half is read from the repository's history, so
// a published build needs all of it (fetch-depth: 0 in the workflow).
const log = changelog()
if (!log.complete) {
  const why =
    'The repository history is not here to read, so the changelog cannot list guides, techniques and packs.'
  if (process.env.CI) throw Error(why + ' Check out with fetch-depth: 0.')
  console.warn(why)
}
fs.writeFileSync(path.join(out, 'changelog.json'), JSON.stringify(log))
fs.writeFileSync(path.join(out, 'changelog.md'), changes(log))
// Cited lines are read straight from GitHub at the pinned revision.
fs.writeFileSync(
  path.join(out, '_headers'),
  [
    '/*',
    '  X-Content-Type-Options: nosniff',
    // Cloudflare Web Analytics counts visits: Cloudflare adds its script to
    // the page as it serves it, and the script reports to Cloudflare. It sets
    // no cookie.
    "  Content-Security-Policy: default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://github.com https://avatars.githubusercontent.com; connect-src 'self' https://raw.githubusercontent.com https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    '/thumbs/*',
    '  Cache-Control: public, max-age=604800',
    // The in-chat cards load the fonts from inside a chat app's own page.
    '/*.woff2',
    '  Cache-Control: public, max-age=2592000',
    '  Access-Control-Allow-Origin: *',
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
