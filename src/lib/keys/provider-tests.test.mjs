import test from 'node:test'
import assert from 'node:assert/strict'
import { testProvider } from './provider-tests.ts'

const KEY = 'sk-ant-SECRETVALUE123456'
const keys = (obj) => (name) => obj[name]
const fakeFetch = (status) => async () => ({ ok: status >= 200 && status < 300, status })

test('200 → ok', async () => {
  const r = await testProvider('anthropic', { fetchImpl: fakeFetch(200), getKey: keys({ ANTHROPIC_API_KEY: KEY }) })
  assert.equal(r.ok, true)
})

test('401 → rejected', async () => {
  const r = await testProvider('openai', { fetchImpl: fakeFetch(401), getKey: keys({ OPENAI_API_KEY: KEY }) })
  assert.equal(r.ok, false)
  assert.match(r.message, /rejected/i)
})

test('network failure → unreachable', async () => {
  const boom = async () => { throw new Error('ECONNRESET') }
  const r = await testProvider('perplexity', { fetchImpl: boom, getKey: keys({ PERPLEXITY_API_KEY: KEY }) })
  assert.equal(r.ok, false)
  assert.match(r.message, /unreachable/i)
})

test('key unset → tells the user where to set it', async () => {
  const r = await testProvider('anthropic', { fetchImpl: fakeFetch(200), getKey: keys({}) })
  assert.equal(r.ok, false)
  assert.match(r.message, /Set ANTHROPIC_API_KEY in Settings/)
})

test('cloudinary needs all three values', async () => {
  const partial = await testProvider('cloudinary', { fetchImpl: fakeFetch(200), getKey: keys({ CLOUDINARY_CLOUD_NAME: 'demo' }) })
  assert.equal(partial.ok, false)
  assert.match(partial.message, /Settings/)
  const full = await testProvider('cloudinary', {
    fetchImpl: fakeFetch(200),
    getKey: keys({ CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' }),
  })
  assert.equal(full.ok, true)
})

test('unknown provider is rejected; messages never contain the key', async () => {
  const bad = await testProvider('nope', { fetchImpl: fakeFetch(200), getKey: keys({}) })
  assert.equal(bad.ok, false)
  for (const status of [200, 401, 500]) {
    const r = await testProvider('anthropic', { fetchImpl: fakeFetch(status), getKey: keys({ ANTHROPIC_API_KEY: KEY }) })
    assert.ok(!r.message.includes('SECRETVALUE'))
  }
})
