import test from 'node:test'
import assert from 'node:assert/strict'
import { isLocalHostname, isLocalRequest, localOnlyEnabled, setupGate } from './public-host.ts'

const h = (o) => ({ get: (n) => o[n.toLowerCase()] ?? null })

test('local host names', () => {
  for (const x of ['localhost', 'localhost:3000', 'pix60', 'pix60:3000', 'pix60.localhost', 'a.b.localhost:8080', '127.0.0.1', '127.0.0.1:3000', '[::1]:3000', 'LOCALHOST'])
    assert.equal(isLocalHostname(x), true, x)
})

test('network host names are not local', () => {
  for (const x of ['example.com', 'pix60.com', '192.168.1.20:3000', '10.0.0.5', '172.16.0.4', 'localhost.evil.com', '127.0.0.1.evil.com', '', null, undefined, '[::2]'])
    assert.equal(isLocalHostname(x), false, String(x))
})

test('proxy headers or PIX60_PUBLIC make a request non-local', () => {
  assert.equal(isLocalRequest(h({ host: 'localhost:3000' }), false, true), true)
  assert.equal(isLocalRequest(h({ host: 'localhost:3000' }), true, true), false)
  assert.equal(isLocalRequest(h({ host: 'localhost:3000', 'x-forwarded-for': '1.2.3.4' }), false, true), false)
  assert.equal(isLocalRequest(h({ host: 'localhost:3000', 'x-forwarded-host': 'pix60.com' }), false, true), false)
  assert.equal(isLocalRequest(h({ host: 'localhost:3000', forwarded: 'for=1.2.3.4' }), false, true), false)
})

test('fail closed: without the local-only opt-in, nothing is local, whatever the Host header says', () => {
  for (const host of ['localhost:3000', '127.0.0.1', 'pix60', 'pix60.localhost', '[::1]:3000'])
    assert.equal(isLocalRequest(h({ host }), false, false), false, host)
  // a spoofed Host + spoofed loopback x-forwarded-for from the network still is not local
  assert.equal(isLocalRequest(h({ host: 'localhost', 'x-forwarded-for': '127.0.0.1' }), false, false), false)
})

test('localOnlyEnabled: needs PIX60_LOCAL_ONLY=1 and a loopback (or unset) bind', () => {
  assert.equal(localOnlyEnabled({}), false)
  assert.equal(localOnlyEnabled({ PIX60_LOCAL_ONLY: '0' }), false)
  assert.equal(localOnlyEnabled({ PIX60_LOCAL_ONLY: '1' }), true)
  assert.equal(localOnlyEnabled({ PIX60_LOCAL_ONLY: '1', PIX60_BIND: '127.0.0.1' }), true)
  assert.equal(localOnlyEnabled({ PIX60_LOCAL_ONLY: '1', PIX60_BIND: 'localhost' }), true)
  assert.equal(localOnlyEnabled({ PIX60_LOCAL_ONLY: '1', PIX60_BIND: '0.0.0.0' }), false)
  assert.equal(localOnlyEnabled({ PIX60_LOCAL_ONLY: '1', PIX60_BIND: '192.168.1.5' }), false)
})

test('Next.js-injected forwarded headers (same host, loopback client) do not make a local request remote', () => {
  assert.equal(isLocalRequest(h({ host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000', 'x-forwarded-for': '::1' }), false, true), true)
  assert.equal(isLocalRequest(h({ host: '127.0.0.1:3000', 'x-forwarded-host': '127.0.0.1:3000', 'x-forwarded-for': '::ffff:127.0.0.1' }), false, true), true)
  assert.equal(isLocalRequest(h({ host: 'localhost:3000', 'x-forwarded-host': 'localhost:3000', 'x-forwarded-for': '203.0.113.9' }), false, true), false)
  assert.equal(isLocalRequest(h({ host: 'localhost:3000', 'x-forwarded-for': '127.0.0.1, 203.0.113.9' }), false, true), false)
})

test('setupGate: password set or local = allow everything', () => {
  assert.equal(setupGate({ hasPassword: true, local: false, path: '/dashboard' }), 'allow')
  assert.equal(setupGate({ hasPassword: false, local: true, path: '/dashboard' }), 'allow')
})

test('setupGate: public + no password locks owner pages and APIs, keeps landing and blog visible', () => {
  const g = (path) => setupGate({ hasPassword: false, local: false, path })
  assert.equal(g('/setup'), 'allow')
  assert.equal(g('/api/setup'), 'allow')
  assert.equal(g('/api/health'), 'allow')
  assert.equal(g('/api/blog/view'), 'allow')
  assert.equal(g('/api/blog/clap'), 'allow')
  assert.equal(g('/'), 'allow')
  assert.equal(g('/robots.txt'), 'allow')
  assert.equal(g('/sitemap.xml'), 'allow')
  assert.equal(g('/acme/some-post'), 'allow')
  assert.equal(g('/dashboard'), 'setup')
  assert.equal(g('/dashboard/settings'), 'setup')
  assert.equal(g('/settings'), 'setup')
  assert.equal(g('/connect'), 'setup')
  assert.equal(g('/api/settings/password'), 'block')
  assert.equal(g('/api/settings/keys'), 'block')
  assert.equal(g('/api/setupx'), 'block') // /api/* but not the setup route
})
