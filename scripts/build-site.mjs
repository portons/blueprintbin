// Builds the published site into dist/: the same interface as the local app,
// as static files, with the catalog in one JSON document.
//
//   PARTSBIN_REPO=owner/name PARTSBIN_API=/api node scripts/build-site.mjs
import fs from 'node:fs'
import path from 'node:path'
import {
  root,
  catalogFile,
  siteConfig,
  library,
  picture,
} from '../lib/catalog.mjs'
const out = path.join(root, 'dist')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(path.join(out, 'thumbs'), { recursive: true })
const copy = (from, to) =>
  fs.copyFileSync(path.join(root, from), path.join(out, to))
copy('public/index.html', 'index.html')
copy('public/ui.js', 'ui.js')
copy('public/style.css', 'style.css')
copy('lib/format.mjs', 'format.mjs')
copy('node_modules/lucide/dist/umd/lucide.min.js', 'icons.js')
copy(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'inter.woff2',
)
copy(
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'display.woff2',
)
const catalog = catalogFile()
library()
for (const s of catalog.specs)
  if (s.thumb)
    fs.copyFileSync(
      picture(s.id),
      path.join(out, 'thumbs', s.id + '.' + s.thumb),
    )
fs.writeFileSync(path.join(out, 'catalog.json'), JSON.stringify(catalog))
fs.writeFileSync(
  path.join(out, 'config.js'),
  'window.PARTSBIN = ' +
    JSON.stringify(siteConfig(true, process.env.PARTSBIN_API ?? '/api')),
)
// Cited lines are read straight from GitHub at the pinned revision.
fs.writeFileSync(
  path.join(out, '_headers'),
  "/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://raw.githubusercontent.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'\n",
)
console.log(
  'dist/ ready: ' +
    catalog.techniques.length +
    ' techniques, ' +
    catalog.specs.length +
    ' implementations, ' +
    (fs.statSync(path.join(out, 'catalog.json')).size / 1024).toFixed(0) +
    ' KB catalog',
)
