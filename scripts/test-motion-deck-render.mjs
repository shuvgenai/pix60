/**
 * test-motion-deck-render.mjs — Phase 3 Step 2 manual verification.
 * Builds a real job.motionScenes-shaped fixture (static, scroll, cta) and
 * runs it through renderMotionDeckFromScenes end to end — real ElevenLabs
 * narration, real Puppeteer render, real ffmpeg assembly. Prints ffprobe
 * verification on the final single MP4.
 *
 * Usage:
 *   node --env-file=.env.local scripts/test-motion-deck-render.mjs
 */

import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUTPUT_DIR = path.join(ROOT, '.scratch', 'motion-deck-render-test')

const { GRID_MONO } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-templates/index.ts')))
const { renderMotionDeckFromScenes } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-deck-render.ts')))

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

// Real job.motionScenes-shaped fixture — matches MotionSceneSchema exactly,
// same content shape agent 13 (Motion Script) actually produces.
const motionScenes = [
  {
    sceneId: 1,
    type: 'static',
    content: { headline: 'Anthropic shipped agents inside Slack', body: 'No new app. No new login. Just @Claude.' },
    narration: 'Anthropic just shipped workplace agents directly inside Slack. No new app to install. No new login screen. Just mention Claude in the thread your team already lives in.',
    targetDurationSec: 3,
  },
  {
    sceneId: 2,
    type: 'scroll',
    content: {
      headline: "Here's what changed",
      longformText: 'Claude now reads context from every channel it is invited to. It drafts replies in your team\'s voice, cites the source message, and never sends without a human clicking approve. Admins control which channels it can see, scoped per workspace, revocable at any time. Nothing is trained on your messages by default.',
    },
    narration: "Claude now reads context from every channel it's invited to, drafts replies in your team's voice, and cites the source message. Admins control exactly which channels it can see. Nothing is trained on your messages by default.",
    targetDurationSec: 15,
  },
  {
    sceneId: 3,
    type: 'cta',
    content: { commentTriggerKeyword: 'DEMO', offerLine: "Comment DEMO and I'll send you the workflow." },
    narration: "Comment the word DEMO below and I'll send you the exact workflow, free.",
    targetDurationSec: 4,
  },
]

console.log('[test] Rendering motion deck from 3-scene fixture via renderMotionDeckFromScenes()...')
const finalPath = await renderMotionDeckFromScenes(GRID_MONO, motionScenes, OUTPUT_DIR)

const stat = fs.statSync(finalPath)
const probe = await ffprobeJson(finalPath)
const vStreams = probe.streams.filter(s => s.codec_type === 'video')
const aStreams = probe.streams.filter(s => s.codec_type === 'audio')

console.log('\n' + '='.repeat(72))
console.log('MOTION DECK (via orchestration function) — VERIFICATION')
console.log('='.repeat(72))
console.log(`File:            ${finalPath}`)
console.log(`Size:            ${stat.size} bytes`)
console.log(`Format duration: ${probe.format.duration}s`)
console.log(`Video streams:   ${vStreams.length} — ${vStreams.map(s => `${s.codec_name} ${s.width}x${s.height} ${s.r_frame_rate}fps nb_frames=${s.nb_frames}`).join(', ')}`)
console.log(`Audio streams:   ${aStreams.length} — ${aStreams.map(s => `${s.codec_name} ${s.sample_rate}Hz ${s.channels}ch duration=${s.duration}`).join(', ')}`)

const pass =
  vStreams.length === 1 &&
  aStreams.length === 1 &&
  vStreams[0].width === 1080 &&
  vStreams[0].height === 1920 &&
  parseFloat(probe.format.duration) > 5

console.log(`\nVERDICT: ${pass ? '✓ PASS' : '✗ FAIL'} — single continuous a/v stream, 1080x1920, real duration`)
if (!pass) process.exit(1)
