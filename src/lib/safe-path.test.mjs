import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { isInside, isSafeId } from './safe-path.ts'

const base = path.resolve('/srv/app/data/jobs/2026-11-30')

test('isInside: files below the base are inside', () => {
  assert.equal(isInside(base, path.join(base, 'slides', '1.png')), true)
})

test('isInside: the base itself, parents and ../ traversal are not', () => {
  assert.equal(isInside(base, base), false)
  assert.equal(isInside(base, path.resolve(base, '..')), false)
  assert.equal(isInside(base, path.resolve(base, '..', '..', '.secret')), false)
})

test('isInside: a sibling that merely shares the prefix is not inside (the startsWith bug)', () => {
  assert.equal(isInside(base, base + '-evil/x.png'), false)
})

test('isSafeId: normal ids pass; separators, dots-only and empty fail', () => {
  assert.equal(isSafeId('2026-11-30'), true)
  assert.equal(isSafeId('3f2b8c1e-aaaa-bbbb-cccc-1234567890ab'), true)
  for (const bad of ['', '..', '.', 'a/b', 'a\\b', '../x', 'x/../..', 'a'.repeat(200), 'a b']) {
    assert.equal(isSafeId(bad), false, bad)
  }
})
