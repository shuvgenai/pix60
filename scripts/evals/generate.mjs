/**
 * Pix60 evals, phase 2: re-generate Content + Caption for recent real topics and score the fresh output.
 * Uses the SAME prompts the agents send (buildContentPrompts / buildCaptionPrompts).
 * NEVER writes to data/jobs. Output goes to data/evals/runs/<timestamp>/<job>/.
 *
 *   node scripts/evals/generate.mjs                 → DRY RUN (default): prints prompts size + cost estimate, calls no API
 *   node scripts/evals/generate.mjs --run           → real run: calls the Anthropic API (costs money)
 *   node scripts/evals/generate.mjs --run --count 5 → fewer topics (default 10)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { CHECKS, evaluate } from './checks.mjs'

const __filename = fileURLToPath(import.meta.url)
const ROOT = path.join(path.dirname(__filename), '..', '..')
const args = process.argv.slice(2)
const REAL = args.includes('--run')
const countArg = args.indexOf('--count')
const COUNT = countArg >= 0 ? Math.max(1, parseInt(args[countArg + 1], 10) || 10) : 10

// Cost model (ASSUMED Sonnet-class list prices per million tokens; check your Anthropic console for real rates).
const PRICE_IN = 3
const PRICE_OUT = 15
const EST_OUT_TOKENS = { content: 700, caption: 600 }
const tok = (s) => Math.ceil(String(s).length / 4)

const jitiPath = path.join(ROOT, 'node_modules/.pnpm/jiti@1.21.7/node_modules/jiti/lib/index.js')
const { default: makeJiti } = await import(pathToFileURL(jitiPath).href)
const jiti = makeJiti(__filename, { interopDefault: true, cache: false })
const { buildContentPrompts } = jiti(path.join(ROOT, 'src/lib/agents/content.ts'))
const { buildCaptionPrompts } = jiti(path.join(ROOT, 'src/lib/agents/caption.ts'))
const { readProfile } = jiti(path.join(ROOT, 'src/lib/state.ts'))
const { stripMarkup } = jiti(path.join(ROOT, 'src/lib/utils/markup.ts'))

// Some "topics" in past jobs are instructions the user typed ("Create Carousel of…", "Don't copy…", pasted links).
// They make poor eval inputs, so skip anything that looks like one.
function isCleanTopic(title) {
  const t = String(title).trim()
  if (t.length < 15 || t.length > 140) return false
  if (/\n/.test(t) || /https?:\/\//i.test(t)) return false
  if (/^(create|write|make|use|don'?t|do not|full carousel|generate|follow|same)\b/i.test(t)) return false
  return true
}

// ── pick the most recent real carousel jobs that have a selected topic ──
function recentJobs() {
  const jobsDir = path.join(ROOT, 'data', 'jobs')
  const names = fs
    .readdirSync(jobsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'archive' && !d.name.includes('parked'))
    .map((d) => d.name)
    .sort()
    .reverse()
  const out = []
  for (const name of names) {
    try {
      const job = JSON.parse(fs.readFileSync(path.join(jobsDir, name, 'job.json'), 'utf8'))
      if (job.format && !['carousel', 'reel', 'motion_deck'].includes(job.format)) continue
      const topic = job.topics?.find((t) => t.id === job.selectedTopicId)
      if (!topic?.title) continue
      if (/pix60/i.test(topic.title)) continue // internal test topics
      if (!isCleanTopic(topic.title)) continue // typed instructions, not real topics
      out.push({ name, userId: job.userId, topic: { title: topic.title, evidence: topic.evidence ?? '' } })
    } catch {
      /* skip unreadable job */
    }
    if (out.length >= COUNT) break
  }
  return out
}

const jobs = recentJobs()
if (!jobs.length) {
  console.error('No usable jobs found in data/jobs.')
  process.exit(1)
}

// ── dry run: size + cost, no API ──
const STUB_SLIDES = [
  { type: 'hook', title: 'HOOK TITLE *here.*', copy: 'Twenty words of stand-in copy used only to size the caption prompt for the dry run estimate.' },
  { type: 'content', title: 'INSIGHT *one.*', copy: 'Twenty words of stand-in copy used only to size the caption prompt for the dry run estimate.' },
  { type: 'content', title: 'INSIGHT *two.*', copy: 'Twenty words of stand-in copy used only to size the caption prompt for the dry run estimate.' },
  { type: 'content', title: 'INSIGHT *three.*', copy: 'Twenty words of stand-in copy used only to size the caption prompt for the dry run estimate.' },
  { type: 'cta', title: 'SAVE *this.*', copy: 'Twenty words of stand-in copy used only to size the caption prompt for the dry run estimate.' },
]

let inTok = 0
let outTok = 0
for (const j of jobs) {
  const profile = readProfile(j.userId)
  const c = buildContentPrompts(profile, j.topic)
  const k = buildCaptionPrompts(profile, j.topic, STUB_SLIDES)
  inTok += tok(c.system) + tok(c.user) + tok(k.system) + tok(k.user)
  outTok += EST_OUT_TOKENS.content + EST_OUT_TOKENS.caption
}
const cost = (inTok / 1e6) * PRICE_IN + (outTok / 1e6) * PRICE_OUT

console.log(`\nPix60 evals phase 2 — ${REAL ? 'REAL RUN' : 'DRY RUN (no API calls)'}`)
console.log(`Topics (${jobs.length}), most recent first:`)
for (const j of jobs) console.log(`  - ${j.name}: ${j.topic.title.slice(0, 80)}`)
console.log(`\nEstimate: ~${inTok} input + ~${outTok} output tokens across ${jobs.length * 2} calls`)
console.log(`Approx cost: $${cost.toFixed(2)} (assumes $${PRICE_IN}/M in, $${PRICE_OUT}/M out; verify your real rates)`)

if (!REAL) {
  console.log('\nNothing was sent. Add --run to call the API for real.')
  process.exit(0)
}

// ── real run ──
const { callSonnet, extractJSON } = jiti(path.join(ROOT, 'src/lib/claude.ts'))
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const runDir = path.join(ROOT, 'data', 'evals', 'runs', stamp)
fs.mkdirSync(runDir, { recursive: true })

const results = []
for (const j of jobs) {
  const dir = path.join(runDir, j.name)
  fs.mkdirSync(dir, { recursive: true })
  try {
    const profile = readProfile(j.userId)
    const c = buildContentPrompts(profile, j.topic)
    const parsed = extractJSON(await callSonnet(c.system, c.user))
    const slides = (parsed.slides ?? []).map((s, i) => ({ ...s, id: i + 1 }))
    const content = { topic: j.topic.title, keywords: parsed.keywords ?? [], slides, caption: parsed.caption ?? '' }
    fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify(content, null, 2))

    const k = buildCaptionPrompts(profile, j.topic, slides)
    const cap = extractJSON(await callSonnet(k.system, k.user))
    const tags = (cap.hashtags ?? []).map((h) => (h.startsWith('#') ? h : `#${h}`))
    const finalCaption = `${stripMarkup(cap.caption ?? '')}\n\n${tags.join(' ')}`
    fs.writeFileSync(path.join(dir, 'caption.txt'), finalCaption)

    const r = evaluate({ ...content, _finalCaption: finalCaption })
    results.push({ job: j.name, topic: j.topic.title, ...r })
    console.log(`${r.failed.length ? '✗' : '✔'} ${j.name} (${r.passed}/${CHECKS.length})${r.failed.map((f) => `\n    - ${f.id}: ${f.reason}`).join('')}`)
  } catch (e) {
    results.push({ job: j.name, topic: j.topic.title, passed: 0, failed: [{ id: 'generate', reason: String(e.message ?? e) }] })
    console.log(`✗ ${j.name}: generation failed: ${e.message ?? e}`)
  }
}

const clean = results.filter((r) => r.failed.length === 0).length
console.log(`\n${clean}/${results.length} fresh decks passed every check.`)
fs.writeFileSync(path.join(runDir, 'report.json'), JSON.stringify({ ranAt: new Date().toISOString(), clean, total: results.length, results }, null, 2))
console.log(`Saved: ${path.relative(ROOT, runDir)}`)
process.exit(clean === results.length ? 0 : 1)
