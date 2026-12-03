import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { evaluateJobDir, safetyForJobDir, summarize } from './job.mjs'
import { CHECKS } from './checks.mjs'

const dirWith = (files) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pix60-eval-'))
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(d, name), body)
  return d
}

test('no content.json means no score', () => {
  assert.equal(evaluateJobDir(dirWith({})), null)
})

test('jobs in an older format are not scored', () => {
  const d = dirWith({ 'content.json': '{}', 'job.json': '{"format":"retired"}' })
  assert.equal(evaluateJobDir(d), null)
})

test('scores content and reports failures', () => {
  const r = evaluateJobDir(dirWith({ 'content.json': '{"topic":"Pix60"}' }))
  assert.equal(r.total, CHECKS.length)
  assert.equal(r.passed + r.failed.length, r.total)
  assert.ok(r.failed.some((f) => f.id === 'no-platform-name'))
})

test('final caption from caption.txt is judged for hashtags', () => {
  const r = evaluateJobDir(dirWith({ 'content.json': '{}', 'caption.txt': 'no tags' }))
  assert.ok(r.failed.some((f) => f.id === 'hashtags'))
})

test('broken content.json is a failed read, not a crash', () => {
  const r = evaluateJobDir(dirWith({ 'content.json': '{oops' }))
  assert.equal(r.passed, 0)
  assert.equal(r.failed[0].id, 'read')
})

test('summary counts clean posts and the most failed check', () => {
  const s = summarize([
    { passed: 11, total: 11, failed: [] },
    { passed: 10, total: 11, failed: [{ id: 'hashtags', reason: 'x' }] },
    null,
  ])
  assert.equal(s.scored, 2)
  assert.equal(s.clean, 1)
  assert.deepEqual(s.topFailure, { id: 'hashtags', count: 1 })
  assert.equal(summarize([]).topFailure, null)
})

test('safety covers formats the quality checks skip', () => {
  const d = dirWith({ 'job.json': '{"format":"retired","slides":[{"id":1,"title":"a@b.com","copy":"x"}]}', 'caption.txt': 'ok' })
  assert.equal(safetyForJobDir(d).findings[0].rule, 'email')
})

test('no job.json means no safety report', () => {
  assert.equal(safetyForJobDir(dirWith({})), null)
})

test('broken job.json or missing caption is unreadable', () => {
  assert.equal(safetyForJobDir(dirWith({ 'job.json': '{oops' })).findings[0].rule, 'unreadable')
  assert.equal(safetyForJobDir(dirWith({ 'job.json': '{}' })).status, 'blocked')
})

const KEY = 'sk-ant-' + 'a1B2'.repeat(10) // synthetic
const edited = '{"slides":[{"id":1,"title":"Clean","copy":"Clean"}]}'

test('text still baked into old slide images blocks after an edit', () => {
  const d = dirWith({ 'job.json': edited, 'caption.txt': 'ok' })
  fs.mkdirSync(path.join(d, 'slides'))
  fs.writeFileSync(path.join(d, 'slides', 'manifest.json'), JSON.stringify([{ id: 1, title: 'Clean', copy: KEY }]))
  const r = safetyForJobDir(d)
  assert.equal(r.status, 'blocked')
  assert.match(r.findings[0].where, /rendered/)
})

test('an up-to-date render changes nothing', () => {
  const d = dirWith({ 'job.json': edited, 'caption.txt': 'ok' })
  const before = safetyForJobDir(d)
  fs.mkdirSync(path.join(d, 'slides'))
  fs.writeFileSync(path.join(d, 'slides', 'manifest.json'), '[{"id":1,"title":"Clean","copy":"Clean"}]')
  assert.equal(safetyForJobDir(d).hash, before.hash)
})

test('old motion video text and a broken manifest block', () => {
  const d = dirWith({ 'job.json': '{}', 'caption.txt': 'ok' })
  fs.mkdirSync(path.join(d, 'motion'))
  fs.writeFileSync(path.join(d, 'motion', 'manifest.json'), JSON.stringify([{ sceneId: 1, narration: KEY, content: {} }]))
  assert.equal(safetyForJobDir(d).status, 'blocked')
  fs.writeFileSync(path.join(d, 'motion', 'manifest.json'), '{oops')
  assert.equal(safetyForJobDir(d).findings[0].rule, 'unreadable')
})

test('the hook eyebrow keyword is scanned', () => {
  const d = dirWith({ 'job.json': '{}', 'caption.txt': 'ok', 'content.json': '{"keywords":["a@b.com"]}' })
  assert.equal(safetyForJobDir(d).findings[0].rule, 'email')
})
