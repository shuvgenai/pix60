import test from 'node:test'
import assert from 'node:assert/strict'
import { requestOrigin } from './request-origin.ts'
import { isSameOrigin } from './same-origin.ts'

// Next under `next start` reports req.url as the SERVER's own address (http://localhost:3000/...),
// while the browser talked to http://pix60.localhost — the Host header carries the truth.
const req = (url, headers = {}) => ({ url, headers: new Headers(headers) })

test('uses the Host header, not the server-internal req.url', () => {
  assert.equal(requestOrigin(req('http://localhost:3000/api/x', { host: 'pix60.localhost' })), 'http://pix60.localhost')
  assert.equal(requestOrigin(req('http://localhost:3000/api/x', { host: 'pix60.localhost:8080' })), 'http://pix60.localhost:8080')
})

test('behind a proxy: x-forwarded-proto / x-forwarded-host win', () => {
  const r = req('http://localhost:3000/', { host: 'localhost:3000', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'blog.example.com' })
  assert.equal(requestOrigin(r), 'https://blog.example.com')
})

test('garbage host falls back to req.url origin', () => {
  assert.equal(requestOrigin(req('http://localhost:3000/', { host: 'evil.com/<script>' })), 'http://localhost:3000')
  assert.equal(requestOrigin(req('http://localhost:3000/', {})), 'http://localhost:3000')
})

test('isSameOrigin: browser Origin matching the Host passes; foreign or missing fails', () => {
  const url = 'http://localhost:3000/api/settings/keys'
  assert.equal(isSameOrigin(req(url, { host: 'pix60.localhost', origin: 'http://pix60.localhost' })), true)
  assert.equal(isSameOrigin(req(url, { host: 'pix60.localhost', origin: 'http://evil.com' })), false)
  assert.equal(isSameOrigin(req(url, { host: 'pix60.localhost' })), false)
})
