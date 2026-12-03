import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { openDb } from '../db/open.ts'
import { appSettings } from '../db/schema.ts'
import { createCrypto } from './crypto.ts'
import { createKeyStore, maskKey } from './store.ts'
import { KEY_CATALOG } from './catalog.ts'

function setup(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pix60-keys-'))
  const { db } = openDb(path.join(dir, 'pix60.db'))
  const crypto = createCrypto(dir)
  const store = createKeyStore({ db, crypto, env })
  return { dir, db, crypto, store }
}

test('catalog: unique names, valid groups', () => {
  const names = KEY_CATALOG.map((k) => k.name)
  assert.equal(new Set(names).size, names.length)
  for (const k of KEY_CATALOG) assert.ok(['ai', 'publishing', 'research', 'site'].includes(k.group), k.name)
  for (const n of ['ANTHROPIC_API_KEY', 'CLOUDINARY_API_SECRET', 'META_ACCESS_TOKEN', 'LINKEDIN_CLIENT_ID', 'SITE_URL']) {
    assert.ok(names.includes(n), n)
  }
})

test('set/get round trip; value is trimmed; encrypted at rest', () => {
  const { db, store } = setup()
  store.setKey('ANTHROPIC_API_KEY', '  sk-ant-SECRETVALUE123456\n')
  assert.equal(store.getKey('ANTHROPIC_API_KEY'), 'sk-ant-SECRETVALUE123456')
  const raw = db.select().from(appSettings).all()
  assert.equal(raw.length, 1)
  assert.ok(!raw[0].value.includes('SECRETVALUE'))
})

test('maskKey keeps only first 3 and last 4', () => {
  assert.equal(maskKey('sk-ant-1234567890'), 'sk-…7890')
  assert.equal(maskKey('short'), '••••')
})

test('listKeyStatus never exposes a secret; config kind shows its value', () => {
  const { store } = setup()
  store.setKey('ANTHROPIC_API_KEY', 'sk-ant-SECRETVALUE123456')
  store.setKey('SITE_URL', 'https://example.com')
  const list = store.listKeyStatus()
  assert.ok(!JSON.stringify(list).includes('SECRETVALUE'))
  const a = list.find((k) => k.name === 'ANTHROPIC_API_KEY')
  assert.equal(a.state, 'set')
  assert.equal(a.masked, 'sk-…3456')
  assert.equal(list.find((k) => k.name === 'SITE_URL').masked, 'https://example.com')
  assert.equal(list.find((k) => k.name === 'OPENAI_API_KEY').state, 'unset')
})

test('clear removes the key; empty value clears; env is the fallback only when no row', () => {
  const { store } = setup({ OPENAI_API_KEY: 'from-env' })
  assert.equal(store.getKey('OPENAI_API_KEY'), 'from-env')
  store.setKey('OPENAI_API_KEY', 'from-settings')
  assert.equal(store.getKey('OPENAI_API_KEY'), 'from-settings')
  store.setKey('OPENAI_API_KEY', '   ')
  assert.equal(store.getKey('OPENAI_API_KEY'), 'from-env')
  store.setKey('PERPLEXITY_API_KEY', 'x'.repeat(12))
  store.clearKey('PERPLEXITY_API_KEY')
  assert.equal(store.getKey('PERPLEXITY_API_KEY'), undefined)
})

test('replacing .secret makes keys unreadable, never a crash', () => {
  const { dir, db, store } = setup()
  store.setKey('ANTHROPIC_API_KEY', 'sk-ant-SECRETVALUE123456')
  fs.writeFileSync(path.join(dir, '.secret'), randomBytes(32).toString('base64'))
  const store2 = createKeyStore({ db, crypto: createCrypto(dir), env: {} })
  assert.equal(store2.getKey('ANTHROPIC_API_KEY'), undefined)
  assert.equal(store2.listKeyStatus().find((k) => k.name === 'ANTHROPIC_API_KEY').state, 'unreadable')
  store2.setKey('ANTHROPIC_API_KEY', 'sk-ant-NEWVALUE123456') // re-enter works
  assert.equal(store2.getKey('ANTHROPIC_API_KEY'), 'sk-ant-NEWVALUE123456')
})

test('a corrupted .secret is set aside and replaced — the app keeps working, old keys read unreadable', () => {
  const { dir, db, store } = setup()
  store.setKey('ANTHROPIC_API_KEY', 'sk-ant-SECRETVALUE123456')
  fs.writeFileSync(path.join(dir, '.secret'), 'not-a-valid-key')
  const c2 = createCrypto(dir)
  assert.doesNotThrow(() => c2.appSecret())
  assert.equal(Buffer.from(c2.appSecret(), 'base64').length, 32)
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('.secret.bad-')), 'bad file kept for inspection')
  const store2 = createKeyStore({ db, crypto: c2, env: {} })
  assert.equal(store2.getKey('ANTHROPIC_API_KEY'), undefined)
  store2.setKey('ANTHROPIC_API_KEY', 'sk-ant-NEWVALUE123456')
  assert.equal(store2.getKey('ANTHROPIC_API_KEY'), 'sk-ant-NEWVALUE123456')
})

test('unknown key names are rejected', () => {
  const { store } = setup()
  assert.throws(() => store.setKey('NOT_A_KEY', 'x'))
  assert.throws(() => store.getKey('NOT_A_KEY'))
})

test('requireKey explains where to set a missing key', () => {
  const { store } = setup()
  assert.throws(() => store.requireKey('ANTHROPIC_API_KEY'), /Set ANTHROPIC_API_KEY in Settings/)
  store.setKey('ANTHROPIC_API_KEY', 'sk-ant-abc1234567')
  assert.equal(store.requireKey('ANTHROPIC_API_KEY'), 'sk-ant-abc1234567')
})

test('crypto: round trip and appSecret is stable across instances', () => {
  const { dir, crypto } = setup()
  assert.equal(crypto.decrypt(crypto.encrypt('héllo')), 'héllo')
  assert.equal(createCrypto(dir).appSecret(), crypto.appSecret())
})
