// Draws the site's icons and its share picture into public/. Run it after
// the mark, the name or the tagline changes: npm run brand
//
//   favicon.ico            16, 32 and 48 px, for clients that ask for it by name
//   apple-touch-icon.png   180 px, square: iOS rounds it
//   icon-192.png, -512.png for the home screen, inside the maskable safe zone
//   social.png             1200 x 630, shown when a link to the site is shared
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { chromium } from 'playwright'
import { root, catalogFile, picture } from '../lib/catalog.mjs'
import { server } from '../server.mjs'
const out = (name) => path.join(root, 'public', name)
const mark = fs.readFileSync(out('icon.svg'), 'utf8')
const png = (svg, size) =>
  sharp(Buffer.from(svg), { density: 72 * (size / 48) * 4 })
    .resize(size, size)
    .png()
    .toBuffer()
// An .ico is a list of pictures. Each one here is a PNG.
const sizes = [16, 32, 48]
const icons = await Promise.all(sizes.map((n) => png(mark, n)))
const head = Buffer.alloc(6 + 16 * icons.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(icons.length, 4)
let at = head.length
icons.forEach((icon, i) => {
  const e = 6 + 16 * i
  head.writeUInt8(sizes[i], e)
  head.writeUInt8(sizes[i], e + 1)
  head.writeUInt16LE(1, e + 4)
  head.writeUInt16LE(32, e + 6)
  head.writeUInt32LE(icon.length, e + 8)
  head.writeUInt32LE(at, e + 12)
  at += icon.length
})
fs.writeFileSync(out('favicon.ico'), Buffer.concat([head, ...icons]))
// The same mark on a square that runs to the edges, smaller, so a round or
// squircle mask cuts none of it off.
const square = mark
  .replace(' rx="11"', '')
  .replace('translate(6 7)', 'translate(9.6 10.2) scale(.8)')
fs.writeFileSync(out('apple-touch-icon.png'), await png(square, 180))
for (const n of [192, 512])
  fs.writeFileSync(out('icon-' + n + '.png'), await png(square, n))
// The share picture is the site's own hero, with its own fonts and mesh,
// laid out for a 1200 x 630 card.
const app = server()
await new Promise((done) => app.listen(0, '127.0.0.1', done))
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
})
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  })
  await page.goto('http://127.0.0.1:' + app.address().port + '/#explore')
  await page.waitForSelector('.hero canvas')
  // The four pictures that lead the catalog, no two from one technique.
  const seen = new Set()
  const shots = catalogFile()
    .specs.filter(
      (s) => s.thumb && !seen.has(s.technique) && seen.add(s.technique),
    )
    .slice(0, 4)
    .map((s) => picture(s.id))
    .map(
      (file) =>
        'data:image/jpeg;base64,' + fs.readFileSync(file).toString('base64'),
    )
  await page.evaluate(
    ({ mark, shots }) => {
      document.querySelector('header').remove()
      const hero = document.querySelector('.hero')
      document.querySelector('main').replaceChildren(hero)
      hero.querySelector('.wrap').innerHTML =
        '<div class="card-name">' +
        mark.replace(/<rect[^>]*\/>/, '') +
        'Blueprint Bin</div><h1>Blueprints for game tech</h1><p>Open-source game techniques, explained for your coding agent.</p><div class="card-shots">' +
        shots.map((s) => '<img src="' + s + '">').join('') +
        '</div>'
      const style = document.createElement('style')
      style.textContent = `
        html, body { overflow: hidden; }
        .hero { height: 630px; border: 0; }
        .hero canvas { width: 78%; }
        .hero .wrap { width: auto; max-width: none; margin: 0; padding: 50px 64px 0; }
        .card-name { display: flex; align-items: center; gap: 10px; font: 800 34px Manrope; letter-spacing: -0.04em; }
        .card-name svg { width: 54px; height: 54px; margin-left: -8px; }
        .hero h1 { margin: 34px 0 0; max-width: 640px; font-size: 88px; line-height: 0.98; }
        .hero p { margin: 20px 0 0; max-width: none; font-size: 28px; line-height: 1.3; }
        .card-shots { position: absolute; left: 64px; right: 64px; bottom: 50px; display: flex; gap: 20px; }
        .card-shots img { width: 0; flex: 1; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 14px; border: 1px solid #2c3539; box-shadow: 0 12px 40px #0009; }
      `
      document.head.append(style)
      window.dispatchEvent(new Event('resize'))
    },
    { mark, shots },
  )
  await page.evaluate(() =>
    Promise.all(
      [...document.images].map((i) => i.decode().catch(() => {})),
    ).then(() => document.fonts.ready),
  )
  await page.screenshot({ path: out('social.png') })
} finally {
  await browser.close()
  app.close()
}
for (const f of [
  'favicon.ico',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'social.png',
])
  console.log(f, (fs.statSync(out(f)).size / 1024).toFixed(0) + ' KB')
