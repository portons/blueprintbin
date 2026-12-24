import test from 'node:test'
import assert from 'node:assert/strict'
import { rank, terms } from '../public/find.js'
const list = [
  { title: 'Fog', text: 'Drifts over water and rivers' },
  { title: 'Water surface', text: 'Ripples and caustics' },
  { title: 'Underwater light', text: 'Rays below the surface' },
  { title: 'Ocean waves', text: 'A spectrum of swells' },
]
const find = (q, loose) =>
  rank(list, q, (x) => [x.title, x.text], loose).map((x) => x.title)
test('a match in the title comes before one in the text', () => {
  assert.deepEqual(find('water'), ['Water surface', 'Underwater light', 'Fog'])
})
test('a question finds what its subject finds', () => {
  assert.deepEqual(terms('How do I make oceans'), ['ocean'])
  assert.deepEqual(find('how do I make oceans'), ['Ocean waves'])
})
test('every word has to match, unless the search is loose', () => {
  assert.deepEqual(find('ocean caustics'), [])
  assert.deepEqual(find('ocean caustics', true).sort(), [
    'Ocean waves',
    'Water surface',
  ])
})
test('nothing typed keeps the order, and only filler still searches', () => {
  assert.equal(find('').length, list.length)
  assert.deepEqual(terms('in the'), ['in', 'the'])
})
