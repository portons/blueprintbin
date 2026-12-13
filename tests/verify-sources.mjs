import { validateGuide } from '../lib/guide.mjs'
import { readContent } from '../lib/catalog.mjs'
import assert from 'node:assert/strict'
const { specs } = readContent()
const sources = new Map()
let count = 0
for (const s of specs) {
  const files = []
  for (const path of new Set(s.evidence.map((ref) => ref.path))) {
    const url =
      'https://raw.githubusercontent.com/' +
      s.repo +
      '/' +
      s.sha +
      '/' +
      path.split('/').map(encodeURIComponent).join('/')
    if (!sources.has(url)) {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
      assert.ok(response.ok, url)
      sources.set(
        url,
        (await response.text()).split(/\r?\n/).map((line, i) => [i + 1, line]),
      )
    }
    files.push({ path, rows: sources.get(url) })
  }
  assert.deepEqual(validateGuide(s, files).files, s.files, s.id)
  count += s.files.length
}
console.log(
  count,
  'anchors checked across',
  sources.size,
  'pinned files for',
  specs.length,
  'guides',
)
