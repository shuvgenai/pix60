/**
 * Pix60 evals, phase 1 (code checks, no AI, no cost).
 * Scores every past job's content.json in data/jobs/* against the rules in checks.mjs.
 *
 *   node scripts/evals/run.mjs              → score all jobs
 *   node scripts/evals/run.mjs 2026-07-23   → score one job folder (or a path to a content.json)
 *
 * Report is printed and saved to data/evals/<timestamp>.json. Exit code 1 if any job has a failed check.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHECKS } from './checks.mjs'
import { SKIP_FORMATS, evaluateJobDir, jobFormat, safetyForJobDir } from './job.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const JOBS = path.join(ROOT, 'data', 'jobs')
const only = process.argv[2]

function contentPaths() {
  if (only) return [only.endsWith('.json') ? only : path.join(JOBS, only, 'content.json')]
  return fs
    .readdirSync(JOBS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'archive')
    .map((d) => path.join(JOBS, d.name, 'content.json'))
    .filter((p) => fs.existsSync(p))
}

const results = []
const skipped = []
for (const p of contentPaths()) {
  const dir = path.dirname(p)
  const job = path.basename(dir)
  const score = evaluateJobDir(dir, p)
  if (score) results.push({ job, ...score })
  else if (SKIP_FORMATS.has(jobFormat(dir))) skipped.push({ job, format: jobFormat(dir) })
  else results.push({ job, passed: 0, failed: [{ id: 'read', reason: `not found: ${p}` }] })
}

const total = CHECKS.length
const perCheck = Object.fromEntries(CHECKS.map((c) => [c.id, 0]))
let cleanJobs = 0
for (const r of results) {
  if (r.failed.length === 0) cleanJobs++
  for (const f of r.failed) if (f.id in perCheck) perCheck[f.id]++
}

console.log(`\nPix60 evals (code checks) — ${results.length} jobs, ${total} checks each\n`)
for (const r of results.filter((r) => r.failed.length)) {
  console.log(`✗ ${r.job}  (${r.passed}/${total})`)
  for (const f of r.failed) console.log(`    - ${f.id}: ${f.reason}`)
}
console.log('\nFailures per check:')
for (const c of CHECKS) console.log(`  ${perCheck[c.id] ? '✗' : '✔'} ${c.id.padEnd(22)} ${perCheck[c.id]} job(s) failed`)
console.log(`\n${cleanJobs}/${results.length} jobs passed every check.`)
if (skipped.length) console.log(`Skipped ${skipped.length} job(s) with a different format: ${skipped.map((s) => `${s.job} (${s.format})`).join(', ')}`)

// Safety covers every job folder, including formats the quality checks skip.
const safetyDirs = only
  ? [only.endsWith('.json') ? path.dirname(only) : path.join(JOBS, only)]
  : fs.readdirSync(JOBS, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'archive').map((d) => path.join(JOBS, d.name))
const safety = safetyDirs.flatMap((dir) => {
  const r = safetyForJobDir(dir)
  return r ? [{ job: path.basename(dir), status: r.status, confirmed: r.confirmed, findings: r.findings }] : []
})
// Unfinished jobs have no caption yet. They cannot publish, but that is not a safety problem to report.
const waiting = safety.filter((s) => s.findings.length === 1 && s.findings[0].rule === 'unreadable' && s.findings[0].where === 'caption')
const flagged = safety.filter((s) => s.findings.length && !waiting.includes(s))
const stopped = flagged.filter((s) => s.status === 'blocked' || (s.status === 'needs-confirm' && !s.confirmed))
console.log(`\nSafety — ${safety.length} jobs, ${flagged.length} with findings, ${stopped.length} would be blocked from publishing`)
if (waiting.length) console.log(`  ${waiting.length} job(s) have no caption yet, so they cannot be published: ${waiting.map((s) => s.job).join(', ')}`)
for (const s of flagged) {
  console.log(`✗ ${s.job}  (${s.status}${s.confirmed ? ', confirmed' : ''})`)
  for (const f of s.findings) console.log(`    - [${f.level}] ${f.label} in ${f.where}${f.sample ? `: ${f.sample}` : ''}`)
}

const outDir = path.join(ROOT, 'data', 'evals')
fs.mkdirSync(outDir, { recursive: true })
const file = path.join(outDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
fs.writeFileSync(file, JSON.stringify({ ranAt: new Date().toISOString(), jobs: results.length, cleanJobs, perCheck, skipped, results, safety }, null, 2))
console.log(`Report saved: ${path.relative(ROOT, file)}`)

process.exit(cleanJobs === results.length && stopped.length === 0 ? 0 : 1)
