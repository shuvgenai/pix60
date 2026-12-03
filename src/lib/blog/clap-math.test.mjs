import test from 'node:test'
import assert from 'node:assert/strict'
import { applyClap, CLAP_CAP, formatClaps } from './clap-math.ts'

test('formatClaps shows small numbers as is and thousands compactly', () => {
  assert.equal(formatClaps(0), '0')
  assert.equal(formatClaps(999), '999')
  assert.equal(formatClaps(1000), '1K')
  assert.equal(formatClaps(1250), '1.3K')
  assert.equal(formatClaps(15900), '15.9K')
})

test('first clap from zero adds one', () => {
  assert.deepEqual(applyClap(0), { count: 1, added: true })
})

test('49th -> 50th clap is still allowed', () => {
  assert.deepEqual(applyClap(49), { count: 50, added: true })
})

test('51st clap is refused and count stays at cap', () => {
  assert.deepEqual(applyClap(50), { count: 50, added: false })
})

test('negative or garbage current is treated as zero', () => {
  assert.deepEqual(applyClap(-3), { count: 1, added: true })
})

test('cap constant is 50', () => {
  assert.equal(CLAP_CAP, 50)
})
