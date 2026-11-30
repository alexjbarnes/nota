import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeNote, encodeNote, noteHeading, notePreview } from '../src/notes.ts'

test('note doc round-trips with labels and a reminder', () => {
  const doc = { title: 'Ideas', text: 'first\nsecond', labels: ['gift', 'home'], remindAt: 1750000000000 }
  assert.deepEqual(decodeNote(encodeNote(doc)), doc)
})

test('the removed note colour field is ignored', () => {
  assert.deepEqual(decodeNote('{"title":"t","text":"b","colour":2}'), { title: 't', text: 'b' })
})

test('legacy text notes split the first line into the title', () => {
  assert.deepEqual(decodeNote('Milk\nand eggs\nbread'), {
    title: 'Milk',
    text: 'and eggs\nbread',
  })
  assert.deepEqual(decodeNote('  \n  '), { title: '', text: '' })
})

test('bad colours and labels are dropped, plain text stays text', () => {
  assert.deepEqual(decodeNote('{"title":"t","text":"b","colour":99,"labels":[1,"ok"," "]}'), {
    title: 't',
    text: 'b',
    labels: ['ok'],
  })
  assert.deepEqual(decodeNote('not json'), { title: 'not json', text: '' })
})

test('heading and preview fall back to the first body line', () => {
  assert.equal(noteHeading({ title: '', text: 'one\ntwo' }), 'one')
  assert.equal(notePreview({ title: '', text: 'one\ntwo' }), 'two')
  assert.equal(noteHeading({ title: 'T', text: 'b' }), 'T')
  assert.equal(notePreview({ title: 'T', text: 'b' }), 'b')
})
