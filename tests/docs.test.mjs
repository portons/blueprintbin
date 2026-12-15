// The site's docs: every page is there, every link in them leads somewhere,
// every command they show exists, and the tool reference is the code's own.
import './fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { root, library } from '../lib/catalog.mjs'
import { resolveItem } from '../lib/format.mjs'
import { pages, tools, plain, llms } from '../lib/docs.mjs'
import { html, view } from '../public/docs.js'

const where = {
  site: 'https://blueprintbin.example',
  repo: 'someone/blueprintbin',
}
// The interface's helpers, as the docs renderer needs them.
const h = {
  e: (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    ),
  ic: (n) => '<svg data-icon="' + n + '"></svg>',
  command: (text) => '<pre class="code">' + h.e(text) + '</pre>',
}
const words = (markup) =>
  markup
    .replace(/<pre class="code">[\s\S]*?<\/pre>/g, '')
    .replace(/<code>[\s\S]*?<\/code>/g, '')
    .replace(/<[^>]+>/g, ' ')
const all = pages()

test('Every docs page listed has its file, and every file is listed', () => {
  const files = fs
    .readdirSync(path.join(root, 'docs/site'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
  assert.deepEqual(files.sort(), all.map((p) => p.id).sort())
  for (const p of all) {
    assert.ok(p.title && p.about, p.id + ' has a title and a line about it')
    assert.ok(p.body.length > 400, p.id + ' says something')
    // The page draws the title and the line about it. The file starts below.
    assert.ok(!p.body.startsWith('#'), p.id + ' starts with text')
  }
})

test('Docs render with no Markdown left showing', () => {
  for (const p of all) {
    const text = words(html(p.body, h, where))
    assert.doesNotMatch(text, /\*\*|\]\(|```|\{\{|^#{1,6} /m, p.id)
    assert.doesNotMatch(text, /\u0001/, p.id)
  }
  // Without a repository, a link to it is words and a command names a stand-in.
  const bare = html(
    'See [the form]({{repo}}/issues/new).\n\n```sh\ngit clone {{repo}}.git\n```',
    h,
    { site: 'https://blueprintbin.example', repo: '' },
  )
  assert.match(bare, /<p>See the form\.<\/p>/)
  assert.match(
    bare,
    /git clone https:\/\/github\.com\/&lt;owner&gt;\/blueprintbin/,
  )
  // Bold text can hold code, and markup in a page is shown, not run.
  assert.equal(
    html('**Add `x` now.** <img src=x onerror=alert(1)>', h, where),
    '<p><strong>Add <code>x</code> now.</strong> &lt;img src=x onerror=alert(1)&gt;</p>',
  )
  assert.doesNotMatch(
    html('[x](javascript:alert(1))', h, where),
    /href/,
    'only https and in-site links become links',
  )
})

test('Every link in the docs leads somewhere', () => {
  const ids = new Set(all.map((p) => p.id))
  const views = new Set(['explore', 'browse', 'packs', 'saved'])
  const forms = fs.readdirSync(path.join(root, '.github/ISSUE_TEMPLATE'))
  let seen = 0
  for (const p of all)
    for (const [, url] of p.body.matchAll(/\]\(([^)\s]+)\)/g)) {
      seen++
      if (url.startsWith('#docs/'))
        assert.ok(ids.has(url.slice(6)), p.id + ' links ' + url)
      else if (url.startsWith('#'))
        assert.ok(views.has(url.slice(1)), p.id + ' links ' + url)
      else if (url.startsWith('{{repo}}/issues/new?template='))
        assert.ok(
          forms.includes(url.split('template=')[1]),
          p.id + ' links a form that does not exist: ' + url,
        )
      else assert.fail(p.id + ' links ' + url)
    }
  assert.ok(seen >= 15, seen + ' links checked')
})

test('Every command the docs show exists, with ids from the catalog', () => {
  // The command line's own usage text, which it prints when run bare.
  const usage = fs
    .readFileSync(path.join(root, 'cli.mjs'), 'utf8')
    .match(/'blueprintbin goals[^']*'/)[0]
  const db = library()
  let commands = 0
  for (const p of all)
    for (const [, line] of p.body.matchAll(/^(node cli\.mjs .+)$/gm)) {
      commands++
      const [, name, rest] = line.match(/^node cli\.mjs (\S+)(.*)$/)
      assert.ok(
        new RegExp('(blueprintbin|\\|) ' + name + '\\b').test(usage),
        line + ' is not a command',
      )
      for (const [, flag] of rest.matchAll(/\s(--[a-z-]+)/g))
        assert.ok(usage.includes(flag), line + ' uses ' + flag)
      // An id in an example is a real one, so the example runs as written.
      if (['inspect', 'prompt', 'compare', 'pack'].includes(name))
        for (const id of rest.trim().split(/\s+--/)[0].split(/\s+/))
          assert.ok(
            resolveItem(db, id) || db.packs.some((x) => x.id === id),
            line + ' names ' + id,
          )
    }
  assert.ok(commands >= 12)
})

test('The tool reference is read from the tools themselves', () => {
  const list = tools()
  assert.equal(list.length, 13)
  const mcp = all.find((p) => p.id === 'mcp').body
  for (const t of list) {
    assert.ok(mcp.includes('### `' + t.name + '`'), t.name)
    assert.ok(mcp.includes(t.about), t.name + ' is described')
    // An argument with no description leaves an agent guessing.
    for (const a of t.args) assert.ok(a.about, t.name + '.' + a.name)
  }
  assert.deepEqual(
    list.filter((t) => t.writes).map((t) => t.name),
    ['suggest_repository', 'vote_implementation', 'save_item', 'add_comment'],
  )
  assert.doesNotMatch(mcp, /\{\{tools\}\}/)
})

test('The docs are also published as Markdown and llms.txt for agents', () => {
  for (const p of all) {
    const file = plain(p, where)
    assert.ok(file.startsWith('# ' + p.title + '\n\n' + p.about))
    assert.doesNotMatch(file, /\{\{/)
    // A link to another page of the docs is a link to that page's file.
    assert.doesNotMatch(file, /\]\(#/)
  }
  const mcp = plain(
    all.find((p) => p.id === 'mcp'),
    where,
  )
  assert.match(
    mcp,
    /claude mcp add --transport http blueprintbin https:\/\/blueprintbin\.example\/api\/mcp/,
  )
  assert.match(
    mcp,
    /\[Command line\]\(https:\/\/blueprintbin\.example\/docs\/cli\.md\)/,
  )
  const index = llms(where, 'About.')
  assert.match(index, /^# Blueprint Bin\n\n> About\.\n/)
  for (const p of all)
    assert.ok(index.includes(where.site + '/docs/' + p.id + '.md'), p.id)
  assert.match(index, /https:\/\/blueprintbin\.example\/api\/mcp/)
})

test('The docs view lists the pages and steps between them', () => {
  const first = view(all, '', h, { ...where, hosted: true })
  assert.equal(first.title, all[0].title)
  assert.match(first.html, /class="on" aria-current="page">Start here</)
  assert.doesNotMatch(first.html, /class="step prev"/)
  assert.match(first.html, /class="step next" href="\/docs\/mcp"/)
  assert.match(first.html, /href="\/docs\/start\.md"/)
  assert.match(
    first.html,
    /github\.com\/someone\/blueprintbin\/blob\/main\/docs\/site\/start\.md/,
  )
  const last = view(all, all.at(-1).id, h, where)
  assert.doesNotMatch(last.html, /class="step next"/)
  // A page that does not exist shows the first one.
  assert.equal(view(all, 'nope', h, where).title, all[0].title)
})
