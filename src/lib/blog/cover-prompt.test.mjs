import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCoverPrompt } from './cover-prompt.ts'

const input = { title: 'Why Carousels Beat Reels', keyword: 'instagram carousel tips', brandTone: 'bold, practical', accentColor: '#FF5500' }

test('prompt contains the title, keyword and accent colour', () => {
  const p = buildCoverPrompt(input)
  assert.ok(p.includes('Why Carousels Beat Reels'))
  assert.ok(p.includes('instagram carousel tips'))
  assert.ok(p.includes('#FF5500'))
})

test('prompt forbids text and logos in the image', () => {
  const p = buildCoverPrompt(input).toLowerCase()
  assert.ok(p.includes('no text'))
  assert.ok(p.includes('no logos'))
})

test('prompt never mentions the platform name', () => {
  assert.doesNotMatch(buildCoverPrompt(input), /pix60/i)
})

test('very long titles are trimmed so the prompt stays small', () => {
  const p = buildCoverPrompt({ ...input, title: 'x'.repeat(2000) })
  assert.ok(p.length < 1500)
})

test('an invalid accent colour is left out instead of leaking into the prompt', () => {
  const p = buildCoverPrompt({ ...input, accentColor: 'javascript:alert(1)' })
  assert.doesNotMatch(p, /javascript/)
})
