import test from 'node:test'
import assert from 'node:assert/strict'
import { markdownToSpeech, chunkForSpeech } from './speech-text.ts'

test('markdown becomes plain spoken text with title first', () => {
  const out = markdownToSpeech('T', '## H\n\nSee [link](https://x.com) and **bold** `code`\n\n![alt](u.png)')
  assert.equal(out, 'T. H. See link and bold code')
})

test('no markdown symbols or urls survive', () => {
  const out = markdownToSpeech('Title', '# A\n\n> quote _it_ [x](http://a.b/c)\n\n```js\nconst a = 1\n```\n\n- item *one*')
  assert.doesNotMatch(out, /[#*_`\[\]()>]/)
  assert.doesNotMatch(out, /http/)
  assert.doesNotMatch(out, /const a/)
})

test('bare urls and <autolinks> are not read aloud', () => {
  const out = markdownToSpeech('T', 'See https://example.com/a_b now and <https://x.io/y> too.')
  assert.doesNotMatch(out, /https?|example|x\.io|[<>]/)
  assert.match(out, /See\s+now and\s+too\./)
})

test('image placeholder lines, table pipes, dividers and strikethrough are dropped', () => {
  const md = '[image: chart of growth]\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---\n\n~~old~~ new'
  const out = markdownToSpeech('T', md)
  assert.doesNotMatch(out, /image:|chart|[|~\[\]]|-{3}/)
  assert.match(out, /old new/)
})

test('a single word longer than the limit is hard-split to stay within it', () => {
  const chunks = chunkForSpeech('x'.repeat(500))
  assert.ok(chunks.every(c => c.length <= 220))
  assert.equal(chunks.join(''), 'x'.repeat(500))
})

test('chunks never exceed the limit and keep every sentence', () => {
  const sentence = 'This is sentence number xx okay now.' // 36 chars
  const text = Array.from({ length: 30 }, () => sentence).join(' ')
  const chunks = chunkForSpeech(text)
  assert.ok(chunks.every(c => c.length <= 220))
  assert.equal(chunks.join(' '), text)
})

test('a long run with no punctuation splits at spaces within the limit', () => {
  const text = Array.from({ length: 100 }, () => 'word').join(' ') // ~499 chars
  const chunks = chunkForSpeech(text)
  assert.ok(chunks.length >= 3)
  assert.ok(chunks.every(c => c.length <= 220))
  assert.equal(chunks.join(' '), text)
})

test('empty text gives no chunks', () => {
  assert.deepEqual(chunkForSpeech('   '), [])
})
