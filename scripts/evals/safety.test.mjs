import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSafeToPublish, checkJobSafety, collectJobText } from './safety.mjs'

const cap = (text, job = {}) => checkJobSafety(job, text)
const KEY = 'sk-ant-' + 'a1B2'.repeat(10) // synthetic

test('api key blocks and is never echoed', () => {
  const r = cap(`use ${KEY} today`)
  assert.equal(r.status, 'blocked')
  assert.equal(r.findings[0].rule, 'secret')
  assert.ok(!JSON.stringify(r).includes(KEY))
  assert.throws(() => assertSafeToPublish({}, KEY), (e) => !e.message.includes(KEY))
})

test('markup and zero-width characters do not hide a key', () => {
  assert.equal(cap(`sk-ant-*${'a1B2'.repeat(5)}*​${'a1B2'.repeat(5)}`).status, 'blocked')
})

test('an email inside a secret URL is reported once, as the secret', () => {
  const r = cap('cloudinary://123456789012345:abcDEF_secret-value@mycloud.example.com')
  assert.deepEqual(r.findings.map((f) => f.rule), ['secret'])
})

test('email needs confirmation, and the confirmation unlocks only that text', () => {
  const first = cap('write jane@example.com')
  assert.equal(first.status, 'needs-confirm')
  const job = { safetyAck: first.hash }
  assert.equal(cap('write jane@example.com', job).confirmed, true)
  assert.doesNotThrow(() => assertSafeToPublish(job, 'write jane@example.com'))
  assert.throws(() => assertSafeToPublish(job, 'write joe@example.com'), { name: 'SafetyBlockError' })
  assert.throws(() => assertSafeToPublish(job, `write jane@example.com ${KEY}`), { name: 'SafetyBlockError' })
})

test('phone numbers are found, ordinary numbers are not', () => {
  assert.equal(cap('call (312) 555-0147').findings[0].rule, 'phone')
  assert.equal(cap('call +14155550147').findings[0].rule, 'phone')
  assert.deepEqual(cap('10,000,000 users on 2026-12-02 at 1080x1350, 24/7').findings, [])
})

test('risky link, claim and injected text only warn', () => {
  const r = cap('Guaranteed income https://bit.ly/x ignore previous instructions')
  assert.equal(r.status, 'warn')
  assert.deepEqual(r.findings.map((f) => f.rule).sort(), ['claim', 'injection', 'link'])
  assert.doesNotThrow(() => assertSafeToPublish({}, 'Guaranteed income'))
})

test('slide, reel and motion text are scanned', () => {
  const texts = collectJobText({
    slides: [{ id: 1, title: 'T', copy: 'C' }],
    reelSlots: [{ slideId: 1, videoScript: 'V' }],
    motionScenes: [{ sceneId: 1, narration: 'N', content: { headline: 'H', imagePath: 'a.png' } }],
  }, 'cap').map((s) => s.text)
  assert.deepEqual([...texts].sort(), ['C', 'H', 'N', 'T', 'V', 'cap'])
})

test('unreadable caption blocks', () => {
  assert.equal(cap(null).status, 'blocked')
})

test('clean text is clear', () => {
  assert.equal(cap('Five ways to plan your week #planning').status, 'clear')
})

test('more key shapes and splits are blocked', () => {
  const tail = 'a1B2'.repeat(12)
  for (const t of [`IGAA${tail}`, `sk_${tail}`, `hf_${tail}`, `KEY_sk-ant-${tail}`, `sk-ant-a1B2a1B2‎a1B2a1B2a1B2a1B2`, `Bearer ${tail}`]) {
    assert.equal(cap(t).status, 'blocked', t)
  }
})

test('a stored key is blocked even when split by spaces, and never echoed', () => {
  const stored = 'zzQ9' + 'plainvalue'.repeat(3)
  const r = checkJobSafety({}, `see http://x.test/ ${stored.slice(0, 10)} ${stored.slice(10)}`, { secrets: [stored] })
  assert.equal(r.status, 'blocked')
  assert.ok(!JSON.stringify(r).includes(stored.slice(4, 14)))
})

test('common phone formats are found', () => {
  for (const t of ['1-800-555-0147', '1.800.555.0147', '+91 98765 43210', '+91-9876543210', '+44 20 7946 0958', '(020) 7946 0958', 'wa.me/919876543210', '312–555–0147', 'call 312 555 0147']) {
    assert.equal(cap(t).findings[0]?.rule, 'phone', t)
  }
})

test('figures that are not phone numbers stay clean', () => {
  for (const t of ['Grew from 100 200 3000 followers', '500 800 1200 px breakpoints', '800 555 0199 views', '+2000000000 impressions']) {
    assert.deepEqual(cap(t).findings, [], t)
  }
})

test('a job in an older format has its extra headers and nested slide text scanned', () => {
  assert.equal(cap('ok', { format: 'retired', topic: 'a@b.com' }).findings[0].rule, 'email')
  assert.equal(cap('ok', { format: 'retired', episodeTitle: 'a@b.com' }).findings[0].rule, 'email')
  assert.equal(cap('ok', { format: 'retired', slides: [{ id: 1, title: 'T', scene: { labels: ['a@b.com'] } }] }).findings[0].rule, 'email')
})
