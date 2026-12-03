import test from 'node:test'
import assert from 'node:assert/strict'
import { pickVoice } from './voice-pick.ts'

const voices = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US' },
  { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
  { name: 'Google UK English Male', lang: 'en-GB' },
  { name: 'Google UK English Female', lang: 'en-GB' },
  { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
  { name: 'Hindi voice', lang: 'hi-IN' },
]

test('prefers a female-named voice for American English', () => {
  const r = pickVoice(voices, 'en-US')
  assert.equal(r.voice?.name, 'Microsoft Zira - English (United States)')
  assert.equal(r.exact, true)
})

test('prefers the female British voice over the male one', () => {
  const r = pickVoice(voices, 'en-GB')
  assert.equal(r.voice?.name, 'Google UK English Female')
  assert.equal(r.exact, true)
})

test('falls back to any voice of the accent, flagged as not exact', () => {
  const r = pickVoice(voices, 'en-IN')
  assert.equal(r.voice?.name, 'Microsoft Ravi - English (India)')
  assert.equal(r.exact, false)
})

test('underscore locales (Android) are matched too', () => {
  const r = pickVoice([{ name: 'English India female', lang: 'en_IN' }], 'en-IN')
  assert.equal(r.voice?.name, 'English India female')
  assert.equal(r.exact, true)
})

test('no voice for the accent gives null', () => {
  assert.deepEqual(pickVoice([{ name: 'Hindi voice', lang: 'hi-IN' }], 'en-IN'), { voice: null, exact: false })
  assert.deepEqual(pickVoice([], 'en-US'), { voice: null, exact: false })
})
