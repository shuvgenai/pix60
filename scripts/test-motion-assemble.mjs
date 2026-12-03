/**
 * test-motion-assemble.mjs — Phase 3 Step 1 manual verification.
 * Renders the same 3 real narrated scenes as Phase 2 (static, scroll, cta —
 * 'clip' has no renderer yet, a pre-existing Phase 1 gap, not this script's
 * scope), concatenates them into one continuous MP4 via motion-assembler.ts,
 * and prints ffprobe verification: total duration, single continuous audio
 * stream, resolution, frame count.
 *
 * Usage:
 *   node --env-file=.env.local scripts/test-motion-assemble.mjs
 */

import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUTPUT_DIR = path.join(ROOT, '.scratch', 'motion-assemble-test')

const { GRID_MONO } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-templates/index.ts')))
const {
  renderStaticSceneWithNarration,
  renderScrollSceneWithNarration,
  renderCtaSceneWithNarration,
} = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-voiceover.ts')))
const { assembleMotionDeck } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-assembler.ts')))

fs.mkdirSync(OUTPUT_DIR, { recursive: true })

function ffprobeJson(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath])
    let out = ''
    let err = ''
    proc.stdout.on('data', d => { out += d.toString() })
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => {
      if (code === 0) resolve(JSON.parse(out))
      else reject(new Error(`ffprobe exited ${code}: ${err}`))
    })
  })
}

console.log('[test] Rendering 3 real narrated scenes (static, scroll, cta)...')

const staticResult = await renderStaticSceneWithNarration(
  GRID_MONO,
  { headline: 'Anthropic shipped agents inside Slack', body: 'No new app. No new login. Just @Claude.' },
  'Anthropic just shipped workplace agents directly inside Slack. No new app to install. No new login screen. Just mention Claude in the thread your team already lives in.',
  OUTPUT_DIR,
)
console.log('  static done:', staticResult.finalPath)

const scrollResult = await renderScrollSceneWithNarration(
  GRID_MONO,
  {
    headline: "Here's what changed",
    longformText: 'Claude now reads context from every channel it is invited to. It drafts replies in your team\'s voice, cites the source message, and never sends without a human clicking approve. Admins control which channels it can see, scoped per workspace, revocable at any time. Nothing is trained on your messages by default.',
  },
  "Claude now reads context from every channel it's invited to, drafts replies in your team's voice, and cites the source message. Admins control exactly which channels it can see. Nothing is trained on your messages by default.",
  OUTPUT_DIR,
)
console.log('  scroll done:', scrollResult.finalPath)

const ctaResult = await renderCtaSceneWithNarration(
  GRID_MONO,
  { commentTriggerKeyword: 'DEMO', offerLine: "Comment DEMO and I'll send you the workflow." },
  "Comment the word DEMO below and I'll send you the exact workflow, free.",
  OUTPUT_DIR,
)
console.log('  cta done:', ctaResult.finalPath)

console.log('\n[test] Assembling scenes into one continuous deck MP4 (order: static -> scroll -> cta)...')
const finalPath = await assembleMotionDeck(
  [staticResult.finalPath, scrollResult.finalPath, ctaResult.finalPath],
  OUTPUT_DIR,
)

const stat = fs.statSync(finalPath)
const probe = await ffprobeJson(finalPath)
const vStreams = probe.streams.filter(s => s.codec_type === 'video')
const aStreams = probe.streams.filter(s => s.codec_type === 'audio')

const expectedTotalDuration =
  parseFloat((await ffprobeJson(staticResult.finalPath)).format.duration) +
  parseFloat((await ffprobeJson(scrollResult.finalPath)).format.duration) +
  parseFloat((await ffprobeJson(ctaResult.finalPath)).format.duration)

console.log('\n' + '='.repeat(72))
console.log('ASSEMBLED MOTION DECK — VERIFICATION')
console.log('='.repeat(72))
console.log(`File:              ${finalPath}`)
console.log(`Size:              ${stat.size} bytes`)
console.log(`Format duration:   ${probe.format.duration}s`)
console.log(`Sum of 3 inputs:   ${expectedTotalDuration.toFixed(3)}s (static+scroll+cta before concat)`)
console.log(`Video streams:     ${vStreams.length} — ${vStreams.map(s => `${s.codec_name} ${s.width}x${s.height} ${s.r_frame_rate}fps nb_frames=${s.nb_frames}`).join(', ')}`)
console.log(`Audio streams:     ${aStreams.length} — ${aStreams.map(s => `${s.codec_name} ${s.sample_rate}Hz ${s.channels}ch duration=${s.duration}`).join(', ')}`)

const pass =
  vStreams.length === 1 &&
  aStreams.length === 1 &&
  vStreams[0].width === 1080 &&
  vStreams[0].height === 1920 &&
  Math.abs(parseFloat(probe.format.duration) - expectedTotalDuration) < 0.5

console.log(`\nVERDICT: ${pass ? '✓ PASS' : '✗ FAIL'} — single continuous a/v stream, 1080x1920, duration accounts for all 3 scenes`)
if (!pass) process.exit(1)
