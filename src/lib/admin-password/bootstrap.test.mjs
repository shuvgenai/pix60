import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapAdminAccess } from './bootstrap.ts'
import { ensureSetupToken, verifySetupToken, clearSetupToken } from './setup-token.ts'
import { verifyPassword } from './password.ts'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pix60-boot-'))
const run = (dataDir, envPassword, hash = null) => {
  let stored = hash
  const logs = []
  const result = bootstrapAdminAccess({ dataDir, envPassword, getHash: () => stored, setHash: (x) => { stored = x }, log: (m) => logs.push(m) })
  return { result, stored: () => stored, logs }
}

test('token: create, verify, clear', () => {
  const d = tmp()
  const t = ensureSetupToken(d)
  assert.ok(t.length >= 16)
  assert.equal(ensureSetupToken(d), t) // stable across restarts
  assert.equal(verifySetupToken(d, t), true)
  assert.equal(verifySetupToken(d, t + 'x'), false)
  assert.equal(verifySetupToken(d, ''), false)
  assert.equal(verifySetupToken(d, 123), false)
  clearSetupToken(d)
  assert.equal(verifySetupToken(d, t), false) // gone = nothing verifies
})

test('no password, no env: setup token created and logged', () => {
  const d = tmp()
  const r = run(d, undefined)
  assert.equal(r.result, 'setup-token')
  const t = fs.readFileSync(path.join(d, '.setup-token'), 'utf8').trim()
  assert.ok(r.logs.join('\n').includes(t))
  assert.equal(r.stored(), null)
})

test('env password seeds the hash and leaves no token', () => {
  const d = tmp()
  ensureSetupToken(d)
  const r = run(d, 'correct horse battery')
  assert.equal(r.result, 'seeded-from-env')
  assert.equal(verifyPassword('correct horse battery', r.stored()), true)
  assert.equal(fs.existsSync(path.join(d, '.setup-token')), false)
})

test('too-short env password is ignored, falls back to token', () => {
  const d = tmp()
  const r = run(d, 'short')
  assert.equal(r.result, 'setup-token')
  assert.equal(r.stored(), null)
})

test('existing password wins over env, and stale token is removed', () => {
  const d = tmp()
  ensureSetupToken(d)
  const r = run(d, 'another long password', 'scrypt$existing$hash')
  assert.equal(r.result, 'has-password')
  assert.equal(r.stored(), 'scrypt$existing$hash')
  assert.equal(fs.existsSync(path.join(d, '.setup-token')), false)
})
