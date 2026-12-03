import test from 'node:test'
import assert from 'node:assert/strict'
import { createLimiter } from './limiter.ts'

const opts = { windowMs: 60_000, perKey: 3, global: 10, maxKeys: 5, baseLockMs: 60_000, maxLockMs: 900_000 }
const T0 = 1_800_000_000_000

test('allows until perKey failures, then locks that key with a retry time', () => {
  const l = createLimiter(opts)
  assert.equal(l.check('a', T0).ok, true)
  for (let i = 0; i < 3; i++) l.fail('a', T0 + i)
  const r = l.check('a', T0 + 10)
  assert.equal(r.ok, false)
  assert.ok(r.retryAfterMs > 0 && r.retryAfterMs <= 60_000)
  assert.equal(l.check('b', T0 + 10).ok, true, 'other keys unaffected')
})

test('lock lifts after the lock time; repeat offenders wait longer (backoff)', () => {
  const l = createLimiter(opts)
  for (let i = 0; i < 3; i++) l.fail('a', T0 + i)
  assert.equal(l.check('a', T0 + 61_000).ok, true)
  for (let i = 0; i < 3; i++) l.fail('a', T0 + 62_000 + i)
  const second = l.check('a', T0 + 62_100)
  assert.equal(second.ok, false)
  assert.ok(second.retryAfterMs > 60_000, 'second lock longer than the first')
})

test('lock time is capped', () => {
  const l = createLimiter(opts)
  let t = T0
  for (let strike = 0; strike < 12; strike++) {
    for (let i = 0; i < 3; i++) l.fail('a', t++)
    t += opts.maxLockMs + 1 // wait it out
  }
  for (let i = 0; i < 3; i++) l.fail('a', t++)
  assert.ok(l.check('a', t).retryAfterMs <= opts.maxLockMs)
})

test('old failures expire out of the window', () => {
  const l = createLimiter(opts)
  l.fail('a', T0); l.fail('a', T0 + 1)
  assert.equal(l.check('a', T0 + 120_000).ok, true)
  l.fail('a', T0 + 120_000)
  assert.equal(l.check('a', T0 + 120_001).ok, true, 'only 1 recent failure')
})

test('global cap blocks everyone', () => {
  const l = createLimiter(opts)
  for (let i = 0; i < 10; i++) l.fail(`ip${i}`, T0 + i)
  assert.equal(l.check('brand-new', T0 + 20).ok, false)
})

test('memory is bounded by evicting the OLDEST keys, not clearing everything', () => {
  const l = createLimiter({ ...opts, global: 1000 }) // high global cap so only per-key history is under test
  for (let i = 0; i < 20; i++) l.fail(`noise${i}`, T0 + 100 + i)
  assert.ok(l.size() <= opts.maxKeys)
  // the most recent key must still be tracked (a clear-all would have forgotten it)
  l.fail('noise19', T0 + 201); l.fail('noise19', T0 + 202)
  assert.equal(l.check('noise19', T0 + 203).ok, false, 'recent key kept its failure history')
})
