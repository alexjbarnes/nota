import test from 'node:test'
import assert from 'node:assert/strict'
import { applyNewOrder, decodeList, encodeList, parseQuickAdd, promoteOrphans, withBlockAtTop } from '../src/checklist.ts'

test('plain text parses as note', () => {
  assert.deepEqual(parseQuickAdd('milk and eggs'), { kind: 'note', data: 'milk and eggs' })
})

test('dashed lines with no title make an untitled list', () => {
  const parsed = parseQuickAdd('- shopping\n- milk\n- [x] bread')
  assert.equal(parsed?.kind, 'list')
  const doc = decodeList(parsed.data)
  assert.equal(doc.title, '')
  assert.deepEqual(doc.rows, [
    { text: 'shopping', done: false, indent: 0 },
    { text: 'milk', done: false, indent: 0 },
    { text: 'bread', done: true, indent: 0 },
  ])
})

test('plain line before the dashes becomes the list title', () => {
  const parsed = parseQuickAdd('Shopping\n- milk\n- eggs')
  assert.equal(parsed?.kind, 'list')
  const doc = decodeList(parsed.data)
  assert.equal(doc.title, 'Shopping')
  assert.deepEqual(doc.rows.map((r) => r.text), ['milk', 'eggs'])
})

test('blank input is rejected', () => {
  assert.equal(parseQuickAdd('   '), null)
})

test('list doc round-trips, legacy arrays still decode, garbage is safe', () => {
  const doc = {
    title: 't',
    colour: 3,
    rows: [
      { text: 'a', done: true, indent: 0, due: 1750000000000, note: 'call first' },
      { text: 'b', done: false, indent: 1 },
    ],
  }
  assert.deepEqual(decodeList(encodeList(doc)), doc)
  assert.deepEqual(decodeList('[{"text":"old","done":false}]'), {
    title: '',
    rows: [{ text: 'old', done: false, indent: 0 }],
  })
  assert.deepEqual(decodeList('not json'), { title: '', rows: [] })
  assert.deepEqual(decodeList('[{"nope":1}]'), { title: '', rows: [] })
  // Bad colour index and non-numeric due are dropped, not trusted.
  assert.equal(decodeList('{"title":"","colour":99,"rows":[]}').colour, undefined)
})

test('reordering only the active rows keeps completed ones', () => {
  const rows = [
    { text: 'a', done: false, indent: 0 },
    { text: 'done1', done: true, indent: 0 },
    { text: 'b', done: false, indent: 0 },
  ]
  // Drag swaps a and b; the done row is not part of the drag order.
  const next = applyNewOrder(rows, [2, 0])
  assert.deepEqual(next.map((r) => r.text), ['b', 'done1', 'a'])
  assert.equal(next.filter((r) => r.done).length, 1)
})

test('starring moves a task block to the top and a step index is left alone', () => {
  const rows = [
    { text: 'a', done: false, indent: 0 },
    { text: 'b', done: false, indent: 0 },
    { text: 'b1', done: false, indent: 1 },
    { text: 'c', done: false, indent: 0 },
  ]
  assert.deepEqual(withBlockAtTop(rows, 1).map((r) => r.text), ['b', 'b1', 'a', 'c'])
  // A step never travels to the top on its own.
  assert.equal(withBlockAtTop(rows, 2), rows)
})

test('promoteOrphans demotes steps with no task above', () => {
  const rows = [
    { text: 'orphan', done: false, indent: 1 },
    { text: 'parent', done: false, indent: 0 },
    { text: 'kept', done: false, indent: 1 },
  ]
  assert.deepEqual(promoteOrphans(rows), [
    { text: 'orphan', done: false, indent: 0 },
    { text: 'parent', done: false, indent: 0 },
    { text: 'kept', done: false, indent: 1 },
  ])
})
