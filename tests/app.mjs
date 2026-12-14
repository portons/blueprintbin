// Draws the in-chat cards (lib/mcp-app.html) the way a chat app does, in
// installed Chrome: a stand-in host built on the MCP Apps SDK's own bridge
// connects to the real MCP endpoint code, reads the ui:// resource, puts it in
// a sandboxed iframe and plays the part of the chat.
//
//   npm run smoke:app            checks only
//   SHOTS=/some/folder npm run smoke:app    also saves pictures of each state
import { chromium } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { library, picture, root } from '../lib/catalog.mjs'
import { serve } from '../worker/mcp.mjs'
const here = path.join(root, 'tests/app-host')
const bundle = (
  await build({
    entryPoints: [path.join(here, 'host.mjs')],
    bundle: true,
    format: 'esm',
    write: false,
    logLevel: 'error',
  })
).outputFiles[0].text
// The endpoint as the Worker serves it, with votes and saves kept in memory.
let origin
const votes = new Map(),
  saves = new Set()
const api = (signedIn) => {
  const need = () => {
    if (!signedIn) throw Error('This needs a personal token.')
  }
  const tally = () => ({
    counts: Object.fromEntries(votes),
    mine: [...votes.keys()],
  })
  return {
    library: async () => library(),
    miss: async () => true,
    site: origin,
    view: async () =>
      fs.readFileSync(path.join(root, 'lib/mcp-app.html'), 'utf8'),
    counts: async () => Object.fromEntries(votes),
    viewer: async () => (signedIn ? { handle: 'tester' } : null),
    async vote(id) {
      need()
      votes.has(id) ? votes.delete(id) : votes.set(id, 1)
      return tally()
    },
    async save(id) {
      need()
      saves.has(id) ? saves.delete(id) : saves.add(id)
      return { counts: {}, mine: [...saves] }
    },
    comments: async () => [],
  }
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/mcp') {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const r = await serve(
      new Request('http://x/mcp', {
        method: req.method,
        headers: req.headers,
        body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
      }),
      api(/^Bearer pb_/.test(req.headers.authorization || '')),
    )
    res.writeHead(r.status, Object.fromEntries(r.headers))
    return res.end(Buffer.from(await r.arrayBuffer()))
  }
  // What the cards take from the published site: pictures and two fonts.
  const thumb = url.pathname.match(/^\/thumbs\/([\w-]+)\.webp$/)
  if (thumb && fs.existsSync(picture(thumb[1]))) {
    res.writeHead(200, { 'Content-Type': 'image/jpeg' })
    return res.end(fs.readFileSync(picture(thumb[1])))
  }
  const font = { '/inter.woff2': 'inter', '/display.woff2': 'manrope' }[
    url.pathname
  ]
  if (font) {
    res.writeHead(200, {
      'Content-Type': 'font/woff2',
      'Access-Control-Allow-Origin': '*',
    })
    return res.end(
      fs.readFileSync(
        path.join(
          root,
          `node_modules/@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`,
        ),
      ),
    )
  }
  if (url.pathname === '/host.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' })
    return res.end(bundle)
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(fs.readFileSync(path.join(here, 'host.html')))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
})
const shots = process.env.SHOTS
if (shots) fs.mkdirSync(shots, { recursive: true })
const errors = []
async function open(args, { theme = 'dark', width = 820, ...more } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: shots ? 2 : 1,
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  if (process.env.DEBUG)
    p.on('console', (m) => console.log('  [' + m.type() + '] ' + m.text()))
  p.on('console', (m) => {
    // The client asks for a stream to listen on and is told there is none.
    if (m.type() === 'error' && !/status of 405/.test(m.text()))
      errors.push(m.text())
  })
  await p.goto(
    origin +
      '/?' +
      new URLSearchParams({ theme, args: JSON.stringify(args), ...more }),
  )
  await p.waitForFunction(() => window.hostReady)
  const view = p.frameLocator('#view')
  const log = (kind) =>
    p.evaluate(
      (k) => window.hostLog.filter((x) => x.kind === k).map((x) => x.detail),
      kind,
    )
  const shot = async (name) => {
    // The host sizes the iframe from what the cards report.
    await p.waitForTimeout(250)
    if (shots)
      await p.screenshot({
        path: path.join(shots, name + '.png'),
        fullPage: true,
      })
  }
  // The iframe is as tall as its content, with nothing cut off.
  const fits = async () => {
    await p.waitForTimeout(250)
    const reported = await p.evaluate(() => window.hostHeight)
    const actual = await view
      .locator('html')
      .evaluate((el) => Math.ceil(el.getBoundingClientRect().height))
    assert.equal(reported, actual, 'the reported height is the real one')
  }
  return { p, view, log, shot, fits, close: () => ctx.close() }
}

// 1. Several cards, then one opened and used.
{
  const { p, view, log, shot, fits, close } = await open({
    ids: [
      'ocean-waves',
      'rollback-netcode',
      'realtime-lighting',
      'not-a-thing',
    ],
    note: 'Water first, then the netcode to share it.',
  })
  // The resource is what the spec says a host may draw.
  const seen = await p.evaluate(() => window.hostView)
  assert.equal(seen.uri, 'ui://blueprintbin/cards.html')
  assert.equal(seen.mimeType, 'text/html;profile=mcp-app')
  assert.deepEqual(seen.meta.ui.csp.resourceDomains, [origin])
  await view.locator('.card').first().waitFor()
  assert.equal(await view.locator('.card').count(), 3)
  assert.match(await view.locator('.note').innerText(), /Water first/)
  // The same list reaches the model as text, with the id that was not found.
  const result = await p.evaluate(() => window.hostResult)
  assert.match(result.content[0].text, /Ocean waves \(ocean-waves\)/)
  assert.match(result.content[0].text, /Not in the catalog.*not-a-thing/)
  await fits()
  await shot('1-cards-dark')
  await view.locator('.card', { hasText: 'Ocean waves' }).click()
  await view.locator('.impl').first().waitFor()
  assert.ok((await view.locator('.impl').count()) >= 2)
  await fits()
  await shot('2-technique-dark')
  // Picking another implementation tells the model where the person is.
  await view.locator('.impl').nth(1).click()
  assert.equal(
    await view.locator('.impl').nth(1).getAttribute('aria-checked'),
    'true',
  )
  const picked = await view.locator('.impl').nth(1).getAttribute('data-id')
  await p.waitForFunction(
    (id) =>
      window.hostLog.some(
        (x) =>
          x.kind === 'model-context' && JSON.stringify(x.detail).includes(id),
      ),
    picked,
  )
  // "Research in this chat" puts a message in the conversation.
  await view.locator('[data-mode="Research"]').click()
  await view.locator('#target').fill('Rust + wgpu')
  await view.locator('[data-act="build"]').click()
  await view.locator('.status', { hasText: 'Sent.' }).waitFor()
  const [sent] = await log('message')
  assert.equal(sent.role, 'user')
  assert.match(sent.content[0].text, /Research how the Blueprint Bin guide/)
  assert.ok(sent.content[0].text.includes('id "' + picked + '"'))
  assert.match(sent.content[0].text, /mode "Research", target "Rust \+ wgpu"/)
  // The target survives a redraw.
  assert.equal(await view.locator('#target').inputValue(), 'Rust + wgpu')
  // The prompt itself, fetched through the host and copied.
  await view.locator('[data-act="copy"]').click()
  await Promise.race([
    view.locator('.status', { hasText: 'Copied.' }).waitFor(),
    view.locator('#promptbox').waitFor(),
  ])
  if (await view.locator('#promptbox').count()) {
    assert.match(
      await view.locator('#promptbox').inputValue(),
      /Target Rust \+ wgpu/,
    )
    await shot('3-prompt-fallback')
    await view.locator('[data-act="back"]').click()
  } else
    assert.match(
      await p.evaluate(() => navigator.clipboard.readText()),
      /Target Rust \+ wgpu/,
    )
  // The guide, read in place, full screen where the host allows it.
  await view.locator('[data-act="read"]').click()
  await view.locator('.reader h1').waitFor()
  assert.ok((await view.locator('.reader h2').count()) > 5)
  assert.deepEqual(await log('display-mode'), ['fullscreen'])
  await shot('4-guide-fullscreen')
  // A source link goes through the host, never straight out of the iframe.
  await view.locator('.reader a').first().click()
  await p.waitForFunction(() =>
    window.hostLog.some((x) => x.kind === 'open-link'),
  )
  assert.match((await log('open-link'))[0].url, /^https:\/\/github\.com\//)
  await view.locator('[data-act="back"]').click()
  await view.locator('.impl').first().waitFor()
  assert.deepEqual(await log('display-mode'), ['fullscreen', 'inline'])
  // Nobody is signed in, so nothing offers to vote or save.
  assert.equal(await view.locator('[data-act="vote"]').count(), 0)
  await view.locator('[data-act="back"]').click()
  await view.locator('.card', { hasText: 'lighting' }).click()
  await view.locator('.steps li').first().waitFor()
  await fits()
  await shot('5-pack-dark')
  await close()
}
// 2. One id opens straight on its technique, in a light chat, with a token.
{
  const { view, shot, fits, close } = await open(
    { ids: ['rollback-netcode'] },
    { theme: 'light', token: 'pb_' + 'x'.repeat(30), named: 1 },
  )
  await view.locator('.impl').first().waitFor()
  assert.equal(await view.locator('[data-act="back"]').count(), 0)
  const id = await view.locator('.impl').first().getAttribute('data-id')
  await view.locator('[data-act="vote"]').click()
  await view.locator('.btn.on', { hasText: 'Your pick' }).waitFor()
  assert.equal(votes.get(id), 1)
  assert.match(await view.locator('.impl .votes').first().innerText(), /1/)
  await view.locator('[data-act="save"]').click()
  await view.locator('.btn.on', { hasText: 'Saved' }).waitFor()
  assert.ok(saves.has('rollback-netcode'))
  await fits()
  await shot('6-technique-light-signed-in')
  await close()
}
// 3. A phone-wide chat.
{
  const { view, shot, fits, close } = await open(
    { ids: ['ocean-waves', 'volumetric-clouds', 'big-scenes-fast'] },
    { width: 390, theme: 'light' },
  )
  await view.locator('.card').first().waitFor()
  await fits()
  await shot('7-cards-narrow-light')
  await view.locator('.card').first().click()
  await view.locator('.impl').first().waitFor()
  const wide = await view
    .locator('html')
    .evaluate((el) => el.scrollWidth > el.clientWidth)
  assert.equal(wide, false, 'nothing runs past the edge')
  await fits()
  await shot('8-technique-narrow-light')
  await close()
}
// 4. While the tool is still running, and when it finds nothing.
{
  const { view, shot, close } = await open(
    { ids: ['nothing-here', 'nor-here'] },
    { slow: 900 },
  )
  await view.locator('.ghost').first().waitFor()
  assert.equal(await view.locator('.ghost').count(), 2)
  await shot('9-waiting')
  await view.locator('.empty').waitFor()
  assert.match(await view.locator('.empty').innerText(), /Unknown id/)
  await shot('10-nothing')
  await close()
}
// 5. A host that cannot take messages still gets the prompt to copy.
{
  const { view, close } = await open({ ids: ['ocean-waves'] }, { bare: '1' })
  await view.locator('.impl').first().waitFor()
  assert.equal(await view.locator('[data-act="build"]').count(), 0)
  assert.match(
    await view.locator('[data-act="copy"]').getAttribute('class'),
    /primary/,
  )
  await close()
}
await browser.close()
server.close()
assert.deepEqual(errors, [])
console.log(
  'The cards draw and act in a chat host' +
    (shots ? ', pictures in ' + shots : ''),
)
