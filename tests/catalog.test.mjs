// The live catalog in content/, held to the rules every entry must keep.
//
// The daily guide check rewrites content/ and then runs these tests, so
// nothing here may name a guide, a repository, a license or a count: any of
// those can change upstream on any day. A test that needs a particular guide
// belongs in another file, against tests/fixtures/content.
import { live } from './fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { check } from '../lib/check.mjs'
import { readContent, picture } from '../lib/catalog.mjs'
import {
  markdown,
  prompt,
  resolveItem,
  implId,
  NO_COPY,
} from '../lib/format.mjs'
import { optedOut } from '../pipeline/optout.mjs'
const seed = readContent(live)

test('The published catalog passes the check a pull request has to pass', async () => {
  const r = await check({ base: live })
  assert.deepEqual(r.problems, [])
  assert.deepEqual(
    r.items.filter((i) => i.problems.length).map((i) => [i.id, i.problems]),
    [],
  )
  assert.equal(r.items.length, seed.specs.length)
})
test('Every published guide has pinned evidence and a research handoff, and every pack resolves', () => {
  assert.ok(seed.specs.length)
  assert.equal(new Set(seed.specs.map((s) => s.id)).size, seed.specs.length)
  for (const s of seed.specs) {
    assert.match(s.sha, /^[0-9a-f]{40}$/, s.id)
    assert.ok(s.evidence.length >= 2, s.id)
    assert.ok(s.license === null || typeof s.license === 'string', s.id)
    const full = prompt(s, seed, 'Implement')
    assert.ok(full.includes(NO_COPY), s.id)
    for (const ref of s.evidence)
      assert.match(s.blobs[ref.path], /^[0-9a-f]{40}$/, s.id)
    assert.ok(markdown(s, seed).includes(s.repo + '/blob/' + s.sha + '/'), s.id)
  }
  for (const pack of seed.packs)
    for (const id of pack.ids)
      assert.ok(resolveItem(seed, id), pack.id + ' ' + id)
})
test('Every published technique owns its guides and serves a goal in the taxonomy', () => {
  const listed = new Map(
    seed.goals.flatMap((g) => g.techniques.map((t) => [t.id, g.id])),
  )
  for (const g of seed.goals) assert.match(g.title, /^I want to /)
  for (const t of seed.techniques) {
    assert.ok(t.title && t.category && t.summary, t.id)
    assert.equal(listed.get(t.id), t.goal, t.id)
    for (const id of t.implementations) {
      const s = seed.specs.find((x) => x.id === id)
      assert.equal(s.technique, t.id, id)
      assert.equal(s.goal, t.goal, id)
      assert.ok(s.id.startsWith(implId(t.id, s.repo)), id)
    }
  }
})
test('No two published guides share a picture, and none cites an opted-out repository', () => {
  const hashes = new Map()
  for (const s of seed.specs) {
    assert.ok(!optedOut(seed.optout, s.repo), s.repo)
    if (!s.thumb) continue
    const hash = createHash('sha256')
      .update(fs.readFileSync(picture(s.id)))
      .digest('hex')
    assert.equal(hashes.get(hash), undefined, s.id + ' has the picture of')
    hashes.set(hash, s.id)
  }
})
