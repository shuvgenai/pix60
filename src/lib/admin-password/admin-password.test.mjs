import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { hashPassword, verifyPassword } from './password.ts'
import { createSession } from './session.ts'
import { canChangePassword } from './guard.ts'

const secret = () => randomBytes(32).toString('base64')
const DAY = 86_400_000

test('verifyPassword: right password passes, wrong fails, garbage hash fails safely', () => {
  const h = hashPassword('correct horse battery')
  assert.equal(verifyPassword('correct horse battery', h), true)
  assert.equal(verifyPassword('wrong', h), false)
  assert.equal(verifyPassword('', h), false)
  assert.equal(verifyPassword('x', 'not-a-hash'), false)
})

test('hashPassword: salted — same password gives different hashes; hash hides the password', () => {
  const a = hashPassword('same-password')
  const b = hashPassword('same-password')
  assert.notEqual(a, b)
  assert.ok(!a.includes('same-password'))
})

test('canChangePassword: first-time setup is open; changing/removing needs the CURRENT password', () => {
  assert.equal(canChangePassword(null, undefined), true) // nothing set yet (default local install)
  const h = hashPassword('current-password-1')
  assert.equal(canChangePassword(h, 'current-password-1'), true)
  assert.equal(canChangePassword(h, 'wrong'), false)
  assert.equal(canChangePassword(h, ''), false)
  assert.equal(canChangePassword(h, undefined), false)
  assert.equal(canChangePassword(h, 12345), false)
})

test('session: signed token verifies until it expires (30 days)', () => {
  const s = createSession(secret())
  const t0 = 1_800_000_000_000
  const token = s.sign(t0)
  assert.equal(s.verify(token, t0 + 1000), true)
  assert.equal(s.verify(token, t0 + 29 * DAY), true)
  assert.equal(s.verify(token, t0 + 31 * DAY), false)
})

test('session: changing the salt (password hash) invalidates existing tokens', () => {
  const sec = secret()
  const t0 = 1_800_000_000_000
  const oldToken = createSession(sec, 'hash-of-old-password').sign(t0)
  assert.equal(createSession(sec, 'hash-of-old-password').verify(oldToken, t0), true)
  assert.equal(createSession(sec, 'hash-of-new-password').verify(oldToken, t0), false)
  assert.equal(createSession(sec, '').verify(oldToken, t0), false)
})

test('session: tampered, malformed and foreign-secret tokens are rejected', () => {
  const s = createSession(secret())
  const t0 = 1_800_000_000_000
  const token = s.sign(t0)
  const [exp, mac] = token.split('.')
  assert.equal(s.verify(`${Number(exp) + 999999999}.${mac}`, t0), false)
  assert.equal(s.verify(`${exp}.${mac.slice(0, -2)}aa`, t0), false)
  assert.equal(s.verify('garbage', t0), false)
  assert.equal(s.verify('', t0), false)
  assert.equal(createSession(secret()).verify(token, t0), false)
})
