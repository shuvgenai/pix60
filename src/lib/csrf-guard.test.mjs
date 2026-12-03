import test from 'node:test'
import assert from 'node:assert/strict'
import { isCrossSiteWrite } from './csrf-guard.ts'

const ME = 'http://pix60.localhost'

test('same-origin writes pass', () => {
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/api/blog', origin: ME, expected: ME }), false)
  assert.equal(isCrossSiteWrite({ method: 'DELETE', path: '/api/admin/blog/abc', origin: ME, expected: ME }), false)
})

test('cross-site writes to /api are blocked (incl. Origin: null from sandboxed frames)', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(isCrossSiteWrite({ method, path: '/api/blog', origin: 'http://evil.com', expected: ME }), true, method)
  }
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/api/blog', origin: 'null', expected: ME }), true)
  assert.equal(isCrossSiteWrite({ method: 'PUT', path: '/api/profile/brand-slug', origin: 'http://pix60.localhost:8080', expected: ME }), true)
})

test('no Origin header (curl, installer, server-to-server) is allowed', () => {
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/api/blog', origin: null, expected: ME }), false)
})

test('reads and non-API paths are never blocked', () => {
  assert.equal(isCrossSiteWrite({ method: 'GET', path: '/api/blog', origin: 'http://evil.com', expected: ME }), false)
  assert.equal(isCrossSiteWrite({ method: 'HEAD', path: '/api/blog', origin: 'http://evil.com', expected: ME }), false)
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/some-page', origin: 'http://evil.com', expected: ME }), false)
})

test('public visitor beacons (views, claps) are exempt', () => {
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/api/blog/view', origin: 'http://other.site', expected: ME }), false)
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/api/blog/clap', origin: 'http://other.site', expected: ME }), false)
  // ...but look-alike paths are not
  assert.equal(isCrossSiteWrite({ method: 'POST', path: '/api/blog/viewer', origin: 'http://other.site', expected: ME }), true)
})
