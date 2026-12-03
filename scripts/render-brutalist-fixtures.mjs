/**
 * render-brutalist-fixtures.mjs — real Puppeteer/ffmpeg render of theme_brutalist's
 * 6 scene kinds (cover, static, prompt-card, screenshot-embed, scroll, cta), using
 * the tenant's real current accent (#B5421A, profile.json's brandStyle fallback)
 * instead of the old rust-orange placeholder — same accent override
 * runSlideDesign() applies at real render time via accentSource: 'tenant'.
 *
 * Each scene renders to its own MP4 (real render path, unchanged), then this script
 * extracts frame 0 as a PNG so the fixtures can be reviewed as still images.
 *
 * Usage:
 *   node scripts/render-brutalist-fixtures.mjs
 */

import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUTPUT_DIR = path.join(ROOT, '.scratch', 'brutalist-fixtures')

const { THEME_BRUTALIST } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-templates/index.ts')))
const {
  renderCoverScene,
  renderStaticScene,
  renderPromptCardScene,
  renderScreenshotEmbedScene,
  renderScrollScene,
  renderCtaScene,
  closeMotionBrowser,
} = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-renderer.ts')))

fs.mkdirSync(OUTPUT_DIR, { recursive: true })

// Same override runSlideDesign() applies for accentSource: 'tenant' templates —
// resolveAccentColor(profile) result for the current sample profile.json
// (no palette color marked isPrimary, so it falls through to the legacy accentColor).
const TENANT_ACCENT = '#B5421A'
const spec = { ...THEME_BRUTALIST, palette: { ...THEME_BRUTALIST.palette, accent: TENANT_ACCENT } }

function extractFrame(mp4Path, pngPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-y', '-i', mp4Path, '-vframes', '1', pngPath], { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg frame extract exited ${code}: ${err.slice(-1000)}`)))
  })
}

const results = []

console.log('[fixtures] accent:', TENANT_ACCENT, '(tenant-resolved, not the old #c65a2e placeholder)')

console.log('[fixtures] cover...')
const coverMp4 = await renderCoverScene(spec, { headline: 'Claude ships *agents* inside Slack' }, 3, OUTPUT_DIR)
await extractFrame(coverMp4, path.join(OUTPUT_DIR, '01-cover.png'))
results.push('01-cover.png')

console.log('[fixtures] static...')
const staticMp4 = await renderStaticScene(spec, { headline: "Here's what changed", body: 'No new app. No new login. Just @Claude.' }, 3, OUTPUT_DIR)
await extractFrame(staticMp4, path.join(OUTPUT_DIR, '02-static.png'))
results.push('02-static.png')

console.log('[fixtures] prompt-card...')
const promptMp4 = await renderPromptCardScene(spec, { commandTag: '/generate', promptText: 'Summarize this week\'s AI product launches for a 6-person agency.' }, 3, OUTPUT_DIR)
await extractFrame(promptMp4, path.join(OUTPUT_DIR, '03-prompt-card.png'))
results.push('03-prompt-card.png')

console.log('[fixtures] screenshot-embed...')
const screenshotMp4 = await renderScreenshotEmbedScene(spec, {
  headline: 'The result',
  imagePath: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
  commandTag: '/result',
  caption: 'Generated in under a minute, no code.',
}, 3, OUTPUT_DIR)
await extractFrame(screenshotMp4, path.join(OUTPUT_DIR, '04-screenshot-embed.png'))
results.push('04-screenshot-embed.png')

console.log('[fixtures] scroll...')
const longformText = Array.from({ length: 6 }, (_, i) => [
  `Paragraph ${i + 1}: Claude now reads context from every channel it is invited to. It drafts replies in your team's voice, cites the source message, and never sends without a human clicking approve.`,
  'Admins control which channels it can see, scoped per workspace, revocable at any time. Nothing is trained on your messages by default.',
  'This paragraph and every one before it should stay at full opacity while the panel scrolls — only the true bottom edge of the visible panel should ever show the fade.',
  'If the fade bug were still present, this line would render dimmed at some scroll position even though it sits in the middle of the content, not at the bottom cutoff.',
].join(' ')).join('\n\n')
const scrollResult = await renderScrollScene(spec, {
  headline: 'Here\'s what changed',
  longformText,
}, 90, OUTPUT_DIR)
console.log(`[fixtures] scroll durationSec=${scrollResult.durationSec}`)
await extractFrame(scrollResult.path, path.join(OUTPUT_DIR, '05-scroll-start.png'))
results.push('05-scroll-start.png')
if (scrollResult.durationSec > 1) {
  await new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-y', '-ss', String(scrollResult.durationSec / 2), '-i', scrollResult.path, '-vframes', '1', path.join(OUTPUT_DIR, '05-scroll-mid.png')], { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg mid-frame extract exited ${code}: ${err.slice(-1000)}`)))
  })
  results.push('05-scroll-mid.png')
}

console.log('[fixtures] cta...')
const ctaMp4 = await renderCtaScene(spec, { commentTriggerKeyword: 'DEMO', offerLine: "Comment DEMO and I'll send you the workflow." }, OUTPUT_DIR)
await extractFrame(ctaMp4, path.join(OUTPUT_DIR, '06-cta.png'))
results.push('06-cta.png')

await closeMotionBrowser()

console.log('\n' + '='.repeat(72))
console.log('FIXTURES RENDERED —', OUTPUT_DIR)
console.log('='.repeat(72))
results.forEach(f => console.log(' -', f))
