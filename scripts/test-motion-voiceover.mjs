/**
 * test-motion-voiceover.mjs — Phase 2 manual verification.
 * Renders 3 real scenes (static, scroll, cta) from the GRID_MONO template,
 * synthesizes real ElevenLabs narration for each, muxes audio into the
 * silent Phase 1 video, and prints ffprobe verification for every output.
 * DOES NOT write to any job data file. DOES NOT wire into the pipeline.
 *
 * Usage:
 *   node --env-file=.env.local scripts/test-motion-voiceover.mjs
 */

import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUTPUT_DIR = path.join(ROOT, '.scratch', 'motion-voiceover-test')

const { GRID_MONO } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-templates/index.ts')))
const {
  renderStaticSceneWithNarration,
  renderScrollSceneWithNarration,
  renderCtaSceneWithNarration,
} = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-voiceover.ts')))

fs.mkdirSync(OUTPUT_DIR, { recursive: true })

function ffprobeJson(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error',
      '-show_format', '-show_streams',
      '-of', 'json',
      filePath,
    ])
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

function volumeDetect(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-i', filePath, '-af', 'volumedetect', '-f', 'null', '-'])
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', () => {
      const meanMatch = err.match(/mean_volume:\s*(-?[\d.]+)\s*dB/)
      const maxMatch = err.match(/max_volume:\s*(-?[\d.]+)\s*dB/)
      resolve({
        mean_volume_db: meanMatch ? parseFloat(meanMatch[1]) : null,
        max_volume_db: maxMatch ? parseFloat(maxMatch[1]) : null,
      })
    })
    proc.on('error', reject)
  })
}

async function report(label, finalPath, narration) {
  const stat = fs.statSync(finalPath)
  const audioStat = fs.statSync(narration.path)
  const probe = await ffprobeJson(finalPath)
  const vStream = probe.streams.find(s => s.codec_type === 'video')
  const aStream = probe.streams.find(s => s.codec_type === 'audio')
  const vol = await volumeDetect(finalPath)

  console.log('\n' + '='.repeat(72))
  console.log(`SCENE: ${label}`)
  console.log('='.repeat(72))
  console.log(`Audio file:  ${narration.path}`)
  console.log(`  size:      ${audioStat.size} bytes`)
  console.log(`  duration:  ${narration.durationSec.toFixed(3)}s (ffprobe on the raw mp3)`)
  console.log(`Muxed MP4:   ${finalPath}`)
  console.log(`  size:      ${stat.size} bytes`)
  console.log(`  format duration: ${probe.format.duration}s`)
  console.log(`  video stream:    codec=${vStream?.codec_name} ${vStream?.width}x${vStream?.height} r_frame_rate=${vStream?.r_frame_rate}`)
  console.log(`  audio stream:    codec=${aStream?.codec_name} sample_rate=${aStream?.sample_rate} channels=${aStream?.channels} duration=${aStream?.duration}`)
  console.log(`  volumedetect:    mean=${vol.mean_volume_db}dB max=${vol.max_volume_db}dB`)
  if (!aStream) console.log('  *** FAIL: no audio stream found ***')
  if (vol.max_volume_db === null || vol.max_volume_db < -50) console.log('  *** WARNING: audio appears silent/near-silent ***')
  return { label, finalPath, size: stat.size, duration: probe.format.duration, hasAudio: !!aStream, vol }
}

const results = []

console.log('[test] Rendering static scene + narration...')
const staticResult = await renderStaticSceneWithNarration(
  GRID_MONO,
  { headline: 'Anthropic shipped agents inside Slack', body: 'No new app. No new login. Just @Claude.' },
  'Anthropic just shipped workplace agents directly inside Slack. No new app to install. No new login screen. Just mention Claude in the thread your team already lives in.',
  OUTPUT_DIR,
)
results.push(await report('static', staticResult.finalPath, staticResult.narration))

console.log('\n[test] Rendering scroll scene + narration...')
const scrollResult = await renderScrollSceneWithNarration(
  GRID_MONO,
  {
    headline: "Here's what changed",
    longformText: 'Claude now reads context from every channel it is invited to. It drafts replies in your team\'s voice, cites the source message, and never sends without a human clicking approve. Admins control which channels it can see, scoped per workspace, revocable at any time. Nothing is trained on your messages by default.',
  },
  "Claude now reads context from every channel it's invited to, drafts replies in your team's voice, and cites the source message. Admins control exactly which channels it can see. Nothing is trained on your messages by default.",
  OUTPUT_DIR,
)
console.log(`  natural scroll duration (pre-conform): ${scrollResult.naturalDurationSec.toFixed(3)}s`)
results.push(await report('scroll', scrollResult.finalPath, scrollResult.narration))

console.log('\n[test] Rendering CTA scene + narration...')
const ctaResult = await renderCtaSceneWithNarration(
  GRID_MONO,
  { commentTriggerKeyword: 'DEMO', offerLine: "Comment DEMO and I'll send you the workflow." },
  "Comment the word DEMO below and I'll send you the exact workflow, free.",
  OUTPUT_DIR,
)
results.push(await report('cta', ctaResult.finalPath, ctaResult.narration))

console.log('\n' + '='.repeat(72))
console.log('VERDICT')
console.log('='.repeat(72))
let allPass = true
for (const r of results) {
  const pass = r.hasAudio && r.vol.max_volume_db !== null && r.vol.max_volume_db > -50
  if (!pass) allPass = false
  console.log(`${r.label.padEnd(8)} ${pass ? '✓ PASS' : '✗ FAIL'}  (${r.size} bytes, ${r.duration}s, audio=${r.hasAudio})`)
}
console.log(allPass ? '\n✓ ALL SCENES PASS — real audio muxed into real video for all 3 scene types' : '\n✗ ONE OR MORE SCENES FAILED')
if (!allPass) process.exit(1)
