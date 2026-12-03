import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, CHECKS } from './checks.mjs'

const good = () => ({
  topic: 'A topic',
  keywords: ['a', 'b', 'c'],
  slides: [
    { id: 1, type: 'hook', title: 'ONE AI, *three brains.*', copy: 'Short hook line here.' },
    { id: 2, type: 'content', title: 'MEET *Sol.*', copy: 'Sol is fast and cheap.' },
    { id: 3, type: 'content', title: 'MEET *Terra.*', copy: 'Terra is balanced.' },
    { id: 4, type: 'content', title: 'MEET *Luna.*', copy: 'Luna reasons deeply.' },
    { id: 5, type: 'cta', title: 'SAVE *this.*', copy: 'Save this and follow for more.' },
  ],
  caption: 'Plain caption text.\n\nSave this post.\n\n#One #Two #Three',
})

const failedIds = (c) => evaluate(c).failed.map((f) => f.id)

test('a good deck passes every check', () => {
  const r = evaluate(good())
  assert.deepEqual(r.failed, [])
  assert.equal(r.passed, CHECKS.length)
})

test('Pix60 anywhere is a failure', () => {
  const c = good()
  c.slides[1].copy = 'Made with Pix60 today.'
  assert.ok(failedIds(c).includes('no-platform-name'))
  const d = good()
  d.caption += ' pix60'
  assert.ok(failedIds(d).includes('no-platform-name'))
})

test('markdown in caption fails; hashtags alone do not', () => {
  for (const bad of ['**bold** text #A #B #C', '# Heading\n#A #B #C', 'use `code` #A #B #C', '[x](http://y) #A #B #C']) {
    const c = good()
    c.caption = bad
    assert.ok(failedIds(c).includes('caption-no-markdown'), bad)
  }
  assert.ok(!failedIds(good()).includes('caption-no-markdown'))
})

test('too long copy and too many/few slides fail', () => {
  const c = good()
  c.slides[1].copy = Array(40).fill('word').join(' ')
  assert.ok(failedIds(c).includes('copy-length'))
  const d = good()
  d.slides = d.slides.slice(0, 3)
  assert.ok(failedIds(d).includes('slide-count'))
})

test('hook first and CTA last are enforced', () => {
  const c = good()
  c.slides[0].type = 'content'
  assert.ok(failedIds(c).includes('hook-first-cta-last'))
})

test('unbalanced * emphasis fails', () => {
  const c = good()
  c.slides[1].title = 'MEET *Sol.'
  assert.ok(failedIds(c).includes('emphasis-markup'))
})

test('hashtag count limits apply to the final caption; a draft alone is not judged', () => {
  const c = good()
  c._finalCaption = 'Text only'
  assert.ok(failedIds(c).includes('hashtags'))
  const d = good()
  d._finalCaption = 'Text ' + Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')
  assert.ok(failedIds(d).includes('hashtags'))
  const e = good()
  e._finalCaption = 'Text ' + Array.from({ length: 22 }, (_, i) => `#t${i}`).join(' ')
  assert.ok(!failedIds(e).includes('hashtags'))
  const f = good()
  f.caption = 'Draft with no hashtags at all'
  assert.ok(!failedIds(f).includes('hashtags'))
})

test('garbage input fails structure instead of crashing', () => {
  assert.ok(evaluate(null).failed.some((f) => f.id === 'structure'))
  assert.ok(evaluate({}).failed.some((f) => f.id === 'structure'))
})
