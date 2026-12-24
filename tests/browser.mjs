// Drives the local app in installed Chrome against temporary copies of the
// library and the catalog. LIVE=1 also scans a public repository.
import { fixture } from './fixture.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
const home = fs.mkdtempSync(join(os.tmpdir(), 'blueprintbin-ui-'))
process.env.BLUEPRINTBIN_DATA = join(home, 'data')
process.env.BLUEPRINTBIN_CONTENT = join(home, 'content')
fs.cpSync(fixture, process.env.BLUEPRINTBIN_CONTENT, { recursive: true })
// One proposal waiting for review, shaped like the pipeline writes them.
const river = JSON.parse(
  fs.readFileSync(
    join(
      process.env.BLUEPRINTBIN_CONTENT,
      'techniques/water-surface-effects/implementations/samg-coder-smartcore-monsoon.json',
    ),
    'utf8',
  ),
)
fs.mkdirSync(join(process.env.BLUEPRINTBIN_DATA, 'pipeline/prop'), {
  recursive: true,
})
fs.writeFileSync(
  join(
    process.env.BLUEPRINTBIN_DATA,
    'pipeline/prop/team-tide--tidal-pools.json',
  ),
  JSON.stringify({
    id: 'team-tide--tidal-pools',
    kind: 'new-technique',
    title: 'Add Tidal pools (team/tide)',
    repo: 'team/tide',
    technique: 'tidal-pools',
    score: 0.9,
    state: 'open',
    created: '2026-12-13T00:00:00Z',
    body: 'Report body',
    files: [
      {
        path: 'content/techniques/tidal-pools/technique.json',
        text: JSON.stringify({
          id: 'tidal-pools',
          title: 'Tidal pools',
          category: 'Water',
          goal: 'add-water',
          summary: 'Fill and drain shore basins with the tide.',
        }),
      },
      {
        path: 'content/techniques/tidal-pools/implementations/team-tide.json',
        text: JSON.stringify({
          ...river,
          id: 'tidal-pools--team-tide',
          technique: 'tidal-pools',
          variant: 'Basin flood fill',
          repo: 'team/tide',
          license: null,
          origin: 'pipeline',
          verify: {
            score: 0.9,
            supported: 9,
            unsupported: 1,
            contradicted: 0,
            overlap: 0,
            flagged: [
              {
                section: 'mechanism',
                claim: 'A claim nobody confirmed',
                verdict: 'unsupported',
                note: 'Not in the cited lines.',
              },
            ],
          },
        }),
      },
    ],
  }),
)
const { server } = await import('../server.mjs')
const { readContent } = await import('../lib/catalog.mjs')
// What the page must show is counted from the fixture catalog.
const seed = readContent()
const published = new Set(seed.techniques.map((t) => t.id))
const guided = (g) => g.techniques.filter((t) => published.has(t.id))
const water = seed.goals.find((g) => g.id === 'add-water')
const licenses = new Map(seed.specs.map((s) => [s.id, s.license]))
const app = server()
await new Promise((r) => app.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
})
const ctx = await browser.newContext({
  permissions: ['clipboard-read', 'clipboard-write'],
  acceptDownloads: true,
})
const p = await ctx.newPage(),
  errors = []
p.setDefaultTimeout(12000)
p.on('pageerror', (err) => errors.push(err.message))
const click = (s) => p.locator(s).first().click()
const check = (s) => p.locator(s).first().waitFor({ state: 'visible' })
const act = (a) => '[data-a="' + a + '"]'
const clip = () => p.evaluate(() => navigator.clipboard.readText())
const toast = () =>
  p.waitForFunction(() => document.querySelector('#toast.show'))
const shot = async (name) => {
  if (process.env.SHOTS)
    await p.screenshot({ path: join(process.env.SHOTS, 'pb-' + name + '.png') })
}
try {
  await p.setViewportSize({ width: 1540, height: 1080 })
  await p.goto(origin)
  await check('.goal')
  await p.waitForLoadState('load')
  await p.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll('img.tile')].map((img) => img.decode()),
    ),
  )
  await shot('desktop')
  // The front page is goals. A goal opens its techniques.
  assert.equal(await p.locator('.goal').count(), seed.goals.length)
  assert.equal(
    await p.locator('.goal.bare').count(),
    seed.goals.filter((g) => !guided(g).length).length,
  )
  await click('.goal[href="/goal/add-water"]')
  await check('h1.goal-title')
  assert.equal(await p.locator('.card').count(), guided(water).length)
  assert.equal(
    await p.locator('.gap').count(),
    water.techniques.length - guided(water).length,
  )
  await shot('goal')
  // All techniques, with working filters. Proposals are not listed.
  await click('nav a[href="/browse"]')
  await check('#filters button')
  assert.equal(await p.locator('.card').count(), seed.techniques.length)
  await click('[data-a=filter][data-id=Water]')
  assert.equal(
    await p.locator('.card').count(),
    seed.techniques.filter((t) => t.category === 'Water').length,
  )
  await click('[data-a=filter][data-id=All]')
  await p.selectOption('#license', 'MIT')
  assert.equal(
    await p.locator('.card').count(),
    seed.techniques.filter((t) =>
      t.implementations.some((id) => licenses.get(id) === 'MIT'),
    ).length,
  )
  await p.selectOption('#license', '')
  // A technique with several implementations ranks them.
  await p.goto(origin + '/#volumetric-clouds')
  await check('.ranked')
  assert.equal(
    await p.locator('.rank').count(),
    seed.techniques.find((t) => t.id === 'volumetric-clouds').implementations
      .length,
  )
  await click('.rank >> nth=1')
  await check('.rank.on')
  assert.match(p.url(), /\/volumetric-clouds--[\w-]+$/)
  await click('nav a[href="/explore"]')
  await check('#search')
  // An entry is a page with sections and the copy-for-AI preview.
  await p.fill('#search', 'erosion')
  await click('.card h3 a')
  await check('.guide h2:text("Worked acceptance case")')
  assert.match(p.url(), /\/terrain-generation-erosion$/)
  assert.equal(await p.locator('.variant').innerText(), 'Hydraulic erosion')
  await shot('entry')
  await click('.lead ' + act('modes'))
  await p.waitForFunction(() =>
    document.querySelector('#size')?.textContent.includes('tokens'),
  )
  await click('dialog [data-mode=Implement]')
  await p.waitForFunction(() =>
    /^Implement/.test(document.querySelector('#preview')?.textContent),
  )
  await click('dialog ' + act('mode'))
  await check('dialog #toast.show')
  assert.match(await clip(), /^Implement/)
  assert.match(
    await clip(),
    /Use the target project’s existing programming language/,
  )
  assert.match(await clip(), /Never copy, paste or transliterate upstream code/)
  assert.match(await clip(), /Erosion\.compute/)
  await p.keyboard.press('Escape')
  // Save, then build a pack that survives a reload and exports both guides.
  await click('.lead ' + act('like'))
  await toast()
  await click('header a[href="/saved"]')
  await check('.heart.liked')
  assert.equal(await p.locator('.card').count(), 1)
  await click('.card ' + act('add'))
  await click('dialog ' + act('newpack'))
  await p.fill('#name', 'Water trial')
  await p.check('input[value=water-surface-effects]')
  await click('#edit button.primary')
  await check('h1:text("Water trial")')
  await p.reload()
  await check('h1:text("Water trial")')
  const [dl] = await Promise.all([
    p.waitForEvent('download'),
    click('.lead ' + act('download')),
  ])
  const text = fs.readFileSync(await dl.path(), 'utf8')
  assert.match(text, /Hydraulic erosion/)
  assert.match(text, /Water surface effects/)
  // Review: read the proposal in place, see its audit, accept it.
  await click('#review-link')
  await check('.proposal')
  await click('.proposal a.primary')
  await check('.banner')
  await check('.guide h2:text("Audit")')
  assert.match(
    await p.locator('.flagged').innerText(),
    /A claim nobody confirmed/,
  )
  assert.match(
    await p.locator('#sec-source .fine').last().innerText(),
    /declares no permissive license/,
  )
  await shot('proposal')
  await click('.banner ' + act('accept'))
  await toast()
  await click('nav a[href="/explore"]')
  await p.fill('#search', 'tidal')
  assert.deepEqual(await p.locator('.card h3').allInnerTexts(), ['Tidal pools'])
  assert.ok(
    fs.existsSync(
      join(
        process.env.BLUEPRINTBIN_CONTENT,
        'techniques/tidal-pools/technique.json',
      ),
    ),
  )
  // Local research still finds saved sources offline.
  await click(act('research'))
  await click('[data-a="example"]')
  await check('#results a.choice')
  await p.keyboard.press('Escape')
  // Docs: the pages open from the nav, and a command copies as written.
  await click('nav a[href="/docs"]')
  await check('.doc h1:text("Start here")')
  await click('.docnav a[href="/docs/mcp"]')
  await check('.doc h1:text("Connect your agent")')
  assert.ok((await p.locator('.doc h3 code').count()) >= 10)
  await click('.doc .cmd >> nth=1 >> ' + act('copycmd'))
  assert.match(await clip(), /^claude mcp add --transport http blueprintbin /)
  await click('.steps .next')
  await check('.doc h1:text("Command line")')
  await shot('docs')
  // Changelog: the written lines, and one part at a time.
  await click('#foot a[href="/changelog"]')
  await check('.log h1:text("Changelog")')
  assert.ok((await p.locator('.logrows li').count()) >= 10)
  await click(act('logarea') + '[data-id="MCP"]')
  await check('.filters .on:text("MCP")')
  assert.deepEqual(
    [...new Set(await p.locator('.part h3').allInnerTexts())],
    ['MCP'],
  )
  await shot('changelog')
  console.log(
    'Gallery, filters, entry page, prompt preview, save, pack persistence, two-guide export, review and accept, offline lookup, docs, changelog passed',
  )
  if (process.env.LIVE) {
    await click(act('research'))
    await p.fill('#source', process.env.SOURCE || 'mrdoob/three.js')
    await p.fill('#focus', 'Water')
    await click('dialog [data-a=live]')
    await p.waitForSelector('#results .choice, #results .error', {
      timeout: 85000,
    })
    console.log((await p.locator('#results').innerText()).slice(0, 300))
    await click('dialog ' + act('group'))
    await click(process.env.MODEL ? '#guide' : '#submit')
    await p.waitForSelector('.entry .guide, #progress .error', {
      timeout: 275000,
    })
    if (await p.locator('#progress .error').count())
      throw Error(await p.locator('#progress').innerText())
    await shot('import')
    if (!process.env.SOURCE)
      assert.match(await p.locator('.entry').innerText(), /Water\.js/)
    console.log((await p.locator('.entry-head').innerText()).slice(0, 300))
  }
  // Back returns to the card someone left from, and a search is part of the
  // address.
  await p.goto(origin + '/browse')
  await check('.card')
  await p.evaluate(() => scrollTo(0, 400))
  const left = await p.evaluate(() => scrollY)
  await p.locator('.card h3 a').nth(3).click()
  await check('.entry-head')
  assert.equal(await p.evaluate(() => scrollY), 0)
  await p.goBack()
  await check('#filters')
  await p.waitForFunction((y) => Math.abs(scrollY - y) < 3, left)
  await p.fill('#search', 'erosion')
  await p.waitForURL(/\/browse\?q=erosion$/)
  await click('.card h3 a')
  await check('.entry-head')
  await p.goBack()
  await check('#filters')
  assert.equal(await p.inputValue('#search'), 'erosion')
  // Picking another implementation keeps the list where it is on screen.
  // A guide opened from anywhere else starts at its top.
  await p.goto(origin + '/volumetric-clouds')
  await check('.rank.on')
  const rows = await p.locator('.rank').count()
  for (const n of [rows - 1, 1, 0]) {
    const row = p.locator('.rank').nth(n)
    await row.evaluate((r) =>
      scrollTo(0, scrollY + r.getBoundingClientRect().top - 150),
    )
    const href = await row.getAttribute('href')
    const top = await p.evaluate(
      (n) => document.querySelectorAll('.rank')[n].getBoundingClientRect().top,
      n,
    )
    await p.evaluate((n) => document.querySelectorAll('.rank')[n].click(), n)
    await check(`.rank.on[href="${href}"]`)
    await p.waitForTimeout(500)
    const now = await p.evaluate(
      () => document.querySelector('.rank.on').getBoundingClientRect().top,
    )
    assert.ok(Math.abs(now - top) < 2, `row ${n} moved from ${top} to ${now}`)
  }
  // The search panel opens anywhere and goes where the first hit points.
  await p.goto(origin + '/docs')
  await check('.doc')
  await p.keyboard.press('/')
  await p.fill('#find', 'how do I make erosion')
  await p.keyboard.press('Enter')
  await check('h1:text("Terrain generation and erosion")')
  // An address with nothing behind it says so.
  await p.goto(origin + '/volumetric-cloudz')
  await check('h3:text("There is no page at this address")')
  await check('.near a[href="/volumetric-clouds"]')
  console.log('Back, shared searches, search panel, unknown address passed')
  await p.setViewportSize({ width: 390, height: 830 })
  await p.goto(origin + '/volumetric-clouds')
  await check('.guide')
  await shot('phone')
  assert.ok(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  )
  // The gallery draws the cards near the screen, and the rest on the way down.
  await p.setViewportSize({ width: 1000, height: 300 })
  await p.goto(origin + '/browse')
  await check('.card')
  const all = parseInt(await p.locator('#count').innerText())
  const first = await p.locator('.card').count()
  assert.ok(first < all, `${first} of ${all} cards drawn before any scroll`)
  // A like draws the list again and keeps the cards it had.
  // Pressed in the page: a driven pointer scrolls by itself to get clear of
  // the bar at the top, and that is not what is measured here.
  await p.evaluate(() => scrollTo(0, 180))
  const y = await p.evaluate(() => scrollY)
  assert.equal(y, 180)
  await p.evaluate(() =>
    document.querySelector('.card [data-a="like"]').click(),
  )
  await toast()
  assert.ok((await p.locator('.card').count()) >= first)
  assert.equal(await p.evaluate(() => scrollY), y)
  await p.waitForFunction(() => {
    scrollTo(0, document.documentElement.scrollHeight)
    return !document.querySelector('.more-cards')
  })
  assert.equal(await p.locator('.card').count(), all)
  // Drawing an open page again, as happens when fresh counts arrive, keeps
  // what is on screen and does not play its entrance a second time.
  for (const [path, what] of [
    ['/browse', '.card'],
    ['/creators', '#people a'],
    ['/goal/add-water', 'main a[href^="/"]:not(.crumb)'],
  ]) {
    await p.goto(origin + path)
    await check(what)
    await p.waitForFunction(() => !document.querySelector('main.fresh'))
    const again = await p.evaluate(async (what) => {
      const was = [...document.querySelectorAll(what)]
      let played = 0
      main.addEventListener('animationstart', () => played++)
      await onpopstate()
      await new Promise((r) => setTimeout(r, 300))
      const now = [...document.querySelectorAll(what)]
      return { played, kept: was.every((x, i) => x === now[i]) }
    }, what)
    assert.deepEqual(again, { played: 0, kept: true }, path)
  }
  assert.deepEqual(errors, [])
  console.log('Phone entry page and gallery scroll passed. No page errors.')
} finally {
  await browser.close()
  app.close()
  fs.rmSync(home, { recursive: true, force: true })
}
