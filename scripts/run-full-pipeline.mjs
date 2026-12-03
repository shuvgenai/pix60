/**
 * Drives the full pipeline: Research → Topics → Content → Slides → Caption → QA.
 * Stops at Gate 4 (QA done). Does NOT approve Gate 4 / publish.
 * Auto-picks the highest-scored topic at Gate 1.
 *
 * Usage: node scripts/run-full-pipeline.mjs
 * Requires: pnpm dev running on localhost:3000
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const BASE = 'http://localhost:3000'
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

async function api(method, endpoint, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } }
  if (body) opts.body = JSON.stringify(body)
  const r = await fetch(`${BASE}${endpoint}`, opts)
  if (!r.ok) {
    const txt = await r.text()
    throw new Error(`${method} ${endpoint} → ${r.status}: ${txt}`)
  }
  return r.json()
}

async function pollUntilGate(targetGate, timeoutMs = 300_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const { pipeline, activeJob } = await api('GET', '/api/pipeline')
    if (!activeJob) {
      if (pipeline.activeJobId === null) throw new Error('Pipeline stopped unexpectedly — no active job')
      await sleep(2000)
      continue
    }
    if (activeJob.status === 'failed') throw new Error(`Pipeline failed at stage ${activeJob.currentStage}: ${activeJob.error}`)
    if (activeJob.status === 'awaiting_approval' && activeJob.currentGate === targetGate) return activeJob
    const running = activeJob.agents.find(a => a.status === 'running')
    process.stdout.write(`\r  ⟳ ${running ? running.name : '…'} (gate ${activeJob.currentGate ?? '–'}, status: ${activeJob.status})   `)
    await sleep(2000)
  }
  throw new Error(`Timed out waiting for gate ${targetGate}`)
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

function hr() { console.log('\n' + '─'.repeat(72)) }

// ── Main ─────────────────────────────────────────────────────────────────────
console.log('\n🚀  Starting full pipeline pass (Research → QA, no publish)\n')

// Check server
await api('GET', '/api/pipeline').catch(() => { throw new Error('Dev server not running. Run: pnpm dev') })

// Abort if a job is already running
const { activeJob: existing } = await api('GET', '/api/pipeline')
if (existing && existing.status === 'running') {
  throw new Error(`Job ${existing.id} already running (stage ${existing.currentStage}). Wait or stop it first.`)
}

// ── Stage 1-3: Schedule → Research → Topics (stops at Gate 1) ───────────────
console.log('▶  Starting pipeline (Schedule → Research → Topics)…')
const { jobId } = await api('POST', '/api/pipeline/run')
console.log(`   Job ID: ${jobId}`)

let job = await pollUntilGate(1)
console.log(`\n✓  Gate 1 reached — Topics ready\n`)

// Print topics, pick highest score
const topics = job.topics ?? []
topics.sort((a, b) => b.score - a.score)
console.log('Topics generated:')
topics.forEach((t, i) => console.log(`  ${i + 1}. [${t.score}] ${t.title}`))
const best = topics[0]
console.log(`\n→ Auto-selecting: [${best.score}] "${best.title}"`)

// ── Approve Gate 1 (topic selected) → stages 4-5: Asset Builder → Content ───
await api('POST', '/api/gate/1/approve', { selectedTopicId: best.id })
console.log('\n▶  Gate 1 approved — running Asset Builder → Content…')
job = await pollUntilGate(2)
console.log(`\n✓  Gate 2 reached — Content ready`)

// ── Approve Gate 2 → stages 6-7: Binder → Slide Design ──────────────────────
await api('POST', '/api/gate/2/approve', {})
console.log('\n▶  Gate 2 approved — running Binder → Slide Design (Puppeteer)…')
job = await pollUntilGate(3, 480_000) // 8min timeout for Puppeteer
console.log(`\n✓  Gate 3 reached — Slides ready`)

// ── Approve Gate 3 → stages 8-9: Caption → QA ────────────────────────────────
await api('POST', '/api/gate/3/approve', {})
console.log('\n▶  Gate 3 approved — running Caption → QA…')
job = await pollUntilGate(4)
console.log(`\n✓  Gate 4 reached — QA complete (NOT publishing)\n`)

// ── Re-read final job state ───────────────────────────────────────────────────
const { activeJob: finalJob } = await api('GET', '/api/pipeline')
const j = finalJob ?? job

// ── Print deck ───────────────────────────────────────────────────────────────
hr()
console.log(`TOPIC: ${j.topic}`)
hr()

const slides = j.slides ?? j.scripts?.[0]?.slides ?? []
slides.forEach((s, i) => {
  console.log(`\nSLIDE ${i + 1} [${s.type.toUpperCase()}]`)
  console.log(`  Title: ${s.title}`)
  console.log(`  Copy:  ${s.copy}`)
})

hr()
console.log('\nCAPTION:\n')
console.log(j.caption ?? '(no caption)')
console.log('\nHASHTAGS:')
console.log((j.hashtags ?? []).join(' '))

hr()
const qa = j.qaResult
if (qa) {
  console.log(`\nQA: ${qa.passed ? '✅ PASSED' : '❌ FAILED'}`)
  if (qa.issues?.length) { console.log('Issues:'); qa.issues.forEach(i => console.log(`  • ${i}`)) }
  if (qa.warnings?.length) { console.log('Warnings:'); qa.warnings.forEach(w => console.log(`  ⚠ ${w}`)) }
} else {
  console.log('\nQA: no result')
}

hr()

// List slide PNGs
const slideDir = path.join(ROOT, 'data/jobs', j.id, 'slides')
if (fs.existsSync(slideDir)) {
  const pngs = fs.readdirSync(slideDir).filter(f => f.endsWith('.png')).sort()
  console.log(`\nSlide PNGs (${pngs.length} files):`)
  pngs.forEach(f => console.log(`  data/jobs/${j.id}/slides/${f}`))
}

console.log(`\nJob folder: data/jobs/${j.id}/`)
console.log('\nDone. Gate 4 is awaiting_approval — safe, nothing published.\n')
