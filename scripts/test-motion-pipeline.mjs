/**
 * test-motion-pipeline.mjs — Task 5 full-pipeline design-upgrade verification.
 *
 * grid-mono: drives the REAL running dev server through the real API routes
 * (POST /api/topics/promote → POST /api/gate/1/approve → POST /api/gate/2/approve
 * → GET /api/jobs/[id] polling), which call the actual orchestrator functions
 * (createMotionDeckPendingJob, approveGate, runPipeline → runSlideDesign, which
 * calls the real buildBrandContext() against the real sample profile).
 * Stops the moment the job reaches Gate 3 (render just completed) — never
 * approves Gate 3 or Gate 4, so Publisher (stage 10) never runs.
 *
 * theme_brutalist: can't go through the same route — orchestrator.ts's
 * assertApprovedMotionTemplateId() rejects non-'approved' templates by design
 * (Task 0b production gate), and status is still 'placeholder'. Instead calls
 * the real renderMotionDeckFromScenes() directly (motion-deck-render.ts —
 * confirmed .ts-extension-safe for standalone Node execution, unlike
 * state.ts/agents/*.ts which use extensionless imports only Next.js's bundler
 * resolves), with brand/accent resolved by mirroring buildBrandContext() /
 * resolveAccentColor() (slide-design.ts) verbatim against the SAME real
 * profile file — those two functions aren't exported and slide-design.ts
 * itself can't be imported standalone, so the logic is copied here rather
 * than reused, but the DATA and ALGORITHM are identical to production. Scene
 * content/narration comes from a real Claude call mirroring motion-script.ts's
 * own prompt construction (same pattern already used by
 * scripts/test-motion-mandate.mjs for a different agent) via claude.ts's real
 * callSonnet/extractJSON (confirmed import-safe — zero local relative imports).
 * index/total/role are computed by the REAL renderMotionDeckFromScenes(), not
 * hand-typed — same function production calls.
 *
 * Usage (dev server must be running via `pnpm dev`):
 *   node --env-file=.env.local scripts/test-motion-pipeline.mjs
 */
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, '.scratch', 'fullpipeline-test')
fs.mkdirSync(OUT_DIR, { recursive: true })
const BASE = process.env.TEST_BASE_URL ?? 'http://localhost:3000'

const REAL_TOPIC = {
  title: 'OpenAI ChatGPT Work just turned non-coders into builders — no Codex knowledge needed',
  evidence: 'July 9, 2026: ChatGPT Work merges ChatGPT + Codex so Maya builds documents, spreadsheets, presentations, and web apps without touching code. Core SMB workflow unlocked. Direct fit: no-code AI for founders.',
  score: 92,
}

function ffprobeJson(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath])
    let out = '', err = ''
    proc.stdout.on('data', d => { out += d.toString() })
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => code === 0 ? resolve(JSON.parse(out)) : reject(new Error(err)))
  })
}

function extractFrame(mp4Path, atSec, pngPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-y', '-ss', String(atSec), '-i', mp4Path, '-frames:v', '1', '-update', '1', pngPath])
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(err)))
  })
}

async function proveScenes(jobId, motionScenes, label) {
  const motionDir = path.join(ROOT, 'data', 'jobs', jobId, 'motion')
  const sceneFiles = fs.readdirSync(motionDir)
    .filter(f => f.startsWith('scene-with-audio-'))
    .map(f => ({ f, mtime: fs.statSync(path.join(motionDir, f)).mtimeMs }))
    .sort((a, b) => a.mtime - b.mtime)
    .map(x => x.f)

  console.log(`[test] ${sceneFiles.length} individual scene files (render order):`)
  const sceneProof = []
  for (let i = 0; i < sceneFiles.length; i++) {
    const scenePath = path.join(motionDir, sceneFiles[i])
    const sceneType = motionScenes[i]?.type ?? '?'
    const sceneProbe = await ffprobeJson(scenePath)
    const sv = sceneProbe.streams.find(s => s.codec_type === 'video')
    const sa = sceneProbe.streams.find(s => s.codec_type === 'audio')
    const pngPath = path.join(OUT_DIR, `${label}-${i + 1}-${sceneType}.png`)
    await extractFrame(scenePath, 0.3, pngPath)
    console.log(`  [${i + 1}/${sceneFiles.length}] ${sceneType.padEnd(16)} video=${sv.duration}s audio=${sa?.duration ?? 'n/a'}s -> ${pngPath}`)
    sceneProof.push({ index: i + 1, type: sceneType, videoDuration: sv.duration, audioDuration: sa?.duration ?? null, png: pngPath })
  }
  return sceneProof
}

// ─── grid-mono: real HTTP pipeline, real buildBrandContext() ───────────────

async function runGridMonoViaRealPipeline(reuseJobId) {
  console.log(`\n${'='.repeat(72)}\n[test] GRID-MONO — real dev-server pipeline\n${'='.repeat(72)}`)

  // Reuse an already-completed real-pipeline job (e.g. after a prior run's
  // real Content/Motion-Script/Slide-Design work already succeeded and only
  // this script's own HTTP polling crashed) instead of re-spending real
  // Claude + ElevenLabs calls to reprove the same thing.
  if (reuseJobId) {
    console.log(`[test] reusing already-completed job ${reuseJobId} (skipping promote/gate1/gate2)`)
    const job = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/jobs', reuseJobId, 'job.json'), 'utf-8'))
    if (job.currentGate !== 3) throw new Error(`reused job ${reuseJobId} is at gate ${job.currentGate}, not 3`)
    console.log(`[test] finalVideoPath: ${job.finalVideoPath}`)
    const finalPath = job.finalVideoPath
    const probe = await ffprobeJson(finalPath)
    const vStream = probe.streams.find(s => s.codec_type === 'video')
    const aStream = probe.streams.find(s => s.codec_type === 'audio')
    console.log(`[test] ffprobe: ${vStream.codec_name} ${vStream.width}x${vStream.height} ${vStream.r_frame_rate}fps | audio ${aStream.codec_name} ${aStream.sample_rate}Hz | duration ${probe.format.duration}s | v/a streams: ${probe.streams.filter(s => s.codec_type === 'video').length}/${probe.streams.filter(s => s.codec_type === 'audio').length}`)
    const sceneProof = await proveScenes(reuseJobId, job.motionScenes, 'grid-mono')
    return { jobId: reuseJobId, templateId: 'grid-mono', finalVideoPath: finalPath, totalDuration: probe.format.duration, sceneProof, motionScenes: job.motionScenes }
  }

  console.log('[test] POST /api/topics/promote — format: motion_deck, motionTemplateId: grid-mono')
  const promoteRes = await fetch(`${BASE}/api/topics/promote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...REAL_TOPIC, format: 'motion_deck', motionTemplateId: 'grid-mono' }),
  })
  const promoteBody = await promoteRes.json()
  if (!promoteRes.ok) throw new Error(`promote failed: ${JSON.stringify(promoteBody)}`)
  const jobId = promoteBody.jobId
  console.log(`[test] job ${jobId}`)

  console.log('[test] POST /api/gate/1/approve')
  const g1 = await fetch(`${BASE}/api/gate/1/approve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId, selectedTopicId: 1, format: 'motion_deck', motionTemplateId: 'grid-mono' }),
  })
  const g1Body = await g1.json()
  if (!g1.ok) throw new Error(`gate1 approve failed: ${JSON.stringify(g1Body)}`)
  console.log(`[test] ${g1Body.message}`)

  console.log('[test] polling for Gate 2 (after Content + Motion Script)...')
  let job = await pollUntilGateOrFail(jobId, [2])

  console.log(`\n[test] Real Content Agent output (job.scripts[0].slides):`)
  console.log(JSON.stringify(job.scripts?.[0]?.slides, null, 2))
  console.log(`\n[test] Real Motion Script Agent output (job.motionScenes):`)
  console.log(job.motionScenes.map((s, i) => `  ${i + 1}. ${s.type} — narration: "${s.narration}"`).join('\n'))

  console.log('\n[test] POST /api/gate/2/approve')
  const g2 = await fetch(`${BASE}/api/gate/2/approve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId }),
  })
  const g2Body = await g2.json()
  if (!g2.ok) throw new Error(`gate2 approve failed: ${JSON.stringify(g2Body)}`)
  console.log(`[test] ${g2Body.message}`)

  console.log('[test] polling for Gate 3 (after Binder + REAL Slide Design render — buildBrandContext fires here)...')
  job = await pollUntilGateOrFail(jobId, [3])

  console.log(`\n[test] STOPPING HERE — currentGate=${job.currentGate}, status=${job.status}. NOT calling gate/3/approve or gate/4/approve. Publisher (stage 10) never runs.`)
  console.log(`[test] finalVideoPath: ${job.finalVideoPath}`)

  const finalPath = job.finalVideoPath
  const probe = await ffprobeJson(finalPath)
  const vStream = probe.streams.find(s => s.codec_type === 'video')
  const aStream = probe.streams.find(s => s.codec_type === 'audio')
  console.log(`[test] ffprobe: ${vStream.codec_name} ${vStream.width}x${vStream.height} ${vStream.r_frame_rate}fps | audio ${aStream.codec_name} ${aStream.sample_rate}Hz | duration ${probe.format.duration}s | v/a streams: ${probe.streams.filter(s => s.codec_type === 'video').length}/${probe.streams.filter(s => s.codec_type === 'audio').length}`)

  const sceneProof = await proveScenes(jobId, job.motionScenes, 'grid-mono')

  return { jobId, templateId: 'grid-mono', finalVideoPath: finalPath, totalDuration: probe.format.duration, sceneProof, motionScenes: job.motionScenes }
}

async function pollUntilGateOrFail(jobId, acceptGates) {
  for (let i = 0; i < 150; i++) {
    await new Promise(r => setTimeout(r, 2000))
    // The render stage is CPU/memory-heavy (Puppeteer + ffmpeg) and can
    // momentarily saturate the dev server enough to drop a keep-alive
    // connection (ECONNRESET) on one poll tick — transient, not a pipeline
    // failure. Skip this tick and keep polling instead of crashing the whole
    // verification run over one flaky request.
    let job
    try {
      const res = await fetch(`${BASE}/api/jobs/${jobId}`)
      ;({ job } = await res.json())
    } catch (err) {
      console.log(`[test] poll tick failed (${err.message}), retrying...`)
      continue
    }
    if (job?.status === 'failed') throw new Error(`job failed: ${job.error}`)
    if (job?.status === 'awaiting_approval' && acceptGates.includes(job.currentGate)) return job
  }
  throw new Error(`timed out waiting for gate ${acceptGates}`)
}

// ─── theme_brutalist: direct render, production-identical brand/context ────

async function runBrutalistViaDirectRender() {
  console.log(`\n${'='.repeat(72)}\n[test] THEME_BRUTALIST — direct render (blocked from real route: status='placeholder')\n${'='.repeat(72)}`)

  const { THEME_BRUTALIST } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-templates/index.ts')))
  const { renderMotionDeckFromScenes } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-deck-render.ts')))
  const { closeMotionBrowser } = await import(pathToFileURL(path.join(ROOT, 'src/lib/motion-renderer.ts')))
  const { callSonnet, extractJSON } = await import(pathToFileURL(path.join(ROOT, 'src/lib/claude.ts')))

  // Mirrors buildBrandContext()/resolveAccentColor() (slide-design.ts) verbatim,
  // against the SAME real profile file — those fns aren't exported and
  // slide-design.ts can't be imported standalone (extensionless imports via
  // state.ts). Same data, same algorithm, different entry point only.
  const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/profile/users/0ab40481-8fa9-4661-a569-231c4edfd24f.json'), 'utf-8'))
  const primaryPalette = (profile.brandStyle?.palette ?? []).find(p => p.isPrimary)
  const resolvedAccent = primaryPalette?.hex || profile.accentColor || '#B5421A'
  const brand = { handle: (profile.instagramHandle || 'yourbrand').replace(/^@/, ''), brandName: profile.brandName || '' }
  console.log(`[test] real profile resolved: handle=@${brand.handle} brandName=${brand.brandName} accent=${resolvedAccent}`)

  const spec = THEME_BRUTALIST.palette.accentSource === 'tenant'
    ? { ...THEME_BRUTALIST, palette: { ...THEME_BRUTALIST.palette, accent: resolvedAccent } }
    : THEME_BRUTALIST

  // Real Claude call mirroring motion-script.ts's exact prompt construction
  // (same pattern scripts/test-motion-mandate.mjs already uses for a
  // different agent) — motion-script.ts itself can't be imported standalone.
  const soul = readAgentFileDirect('motion-script', 'SOUL.md')
  const agentsMd = readAgentFileDirect('motion-script', 'AGENTS.md')
  const FALLBACK_SYSTEM = `You are the Motion Script Agent for a Motion Deck pipeline.
Your job: write short voiceover narration for each scene in a vertical motion video.
Narration must sound spoken aloud, not read off a slide — natural, punchy, no markdown, no asterisks.
Each scene has a target duration; write narration whose word count fits that duration at
roughly 2.5 spoken words per second. Static and CTA scenes are short/punchy. Scroll scenes
are longer-form, explaining or listing detail.
Output must be valid JSON.`
  const systemPrompt = (soul || agentsMd) ? [soul, agentsMd].filter(Boolean).join('\n\n---\n\n') : FALLBACK_SYSTEM

  const hookSlide = { title: 'Your carousel hooks are losing to a 2-second scroll', copy: 'Most AI carousel tools still ship static hooks. Here is what actually stops the thumb.' }
  const ctaSlide = { copy: 'Comment BUILD and I will send you the exact motion deck template, free.' }
  const bodySlides = [
    { title: 'The hook has 0.4 seconds to work', copy: 'Instagram surfaces the first frame before anything else loads.' },
    { title: 'Chrome is orientation, not decoration', copy: 'A topbar with your handle and a scene counter tells a viewer exactly where they are in the story.' },
  ]
  const topic = 'Motion Deck hooks vs static carousel hooks'

  const hasUserImage = false
  const sceneTypes = spec.sceneSequence.filter(t => t !== 'clip' && (t !== 'screenshot-embed' || hasUserImage))
  console.log(`[test] theme_brutalist real scene sequence (post-skip): ${sceneTypes.join(' -> ')}`)

  const briefs = sceneTypes.map((type, idx) => {
    const sceneId = idx + 1
    const targetDurationSec = (type === 'static' || type === 'cover' || type === 'prompt-card' || type === 'screenshot-embed') ? spec.composition.static.holdSec : (type === 'cta' ? spec.composition.cta.holdSec : 15)
    const wordBudget = Math.round(targetDurationSec * 2.5)
    if (type === 'static' || type === 'cover') return `sceneId: ${sceneId}, type: ${type}, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source headline: "${hookSlide.title}", source body: "${hookSlide.copy}"`
    if (type === 'scroll') return `sceneId: ${sceneId}, type: scroll, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source headline: "${hookSlide.title}", source longform: "${bodySlides.map(s => `${s.title}: ${s.copy}`).join(' | ')}"`
    if (type === 'cta') return `sceneId: ${sceneId}, type: cta, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source offer: "${ctaSlide.copy}"`
    return `sceneId: ${sceneId}, type: prompt-card, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source topic: "${topic}", source body: "${hookSlide.copy}"`
  }).join('\n')

  const userPrompt = `Topic: ${topic}

Write narration + scene content for each of these Motion Deck scenes:
${briefs}

For each scene return "content" matching its type:
- static: { "headline": "...", "body": "..." }
- scroll: { "headline": "...", "longformText": "..." }
- cta: { "commentTriggerKeyword": "one short word/phrase to comment for the offer", "offerLine": "..." }
- cover: { "headline": "..." }
- prompt-card: { "commandTag": "a short slash-command-style tag, e.g. /generate", "promptText": "a short imagined prompt or command that plausibly produced this content" }

Return JSON:
{
  "scenes": [
    { "sceneId": 1, "type": "static", "content": { "headline": "...", "body": "..." }, "narration": "..." }
  ]
}`

  console.log('[test] calling REAL Claude (claude.ts callSonnet) for scene content + narration...')
  const response = await callSonnet(systemPrompt, userPrompt)
  const parsed = extractJSON(response)
  const motionScenes = parsed.scenes.map(s => ({
    sceneId: s.sceneId, type: s.type, content: s.content, narration: s.narration,
    targetDurationSec: (s.type === 'static' || s.type === 'cover' || s.type === 'prompt-card') ? spec.composition.static.holdSec : (s.type === 'cta' ? spec.composition.cta.holdSec : 15),
  }))
  console.log(motionScenes.map((s, i) => `  ${i + 1}. ${s.type} — narration: "${s.narration}"`).join('\n'))

  console.log('[test] calling REAL renderMotionDeckFromScenes() — same fn slide-design.ts calls, computes index/total/role internally...')
  const outputDir = path.join(OUT_DIR, 'brutalist-direct', 'motion')
  const finalVideoPath = await renderMotionDeckFromScenes(spec, motionScenes, outputDir, brand)
  console.log(`[test] finalVideoPath: ${finalVideoPath}`)

  const probe = await ffprobeJson(finalVideoPath)
  const vStream = probe.streams.find(s => s.codec_type === 'video')
  const aStream = probe.streams.find(s => s.codec_type === 'audio')
  console.log(`[test] ffprobe: ${vStream.codec_name} ${vStream.width}x${vStream.height} ${vStream.r_frame_rate}fps | audio ${aStream.codec_name} ${aStream.sample_rate}Hz | duration ${probe.format.duration}s | v/a streams: ${probe.streams.filter(s => s.codec_type === 'video').length}/${probe.streams.filter(s => s.codec_type === 'audio').length}`)

  const sceneFiles = fs.readdirSync(outputDir)
    .filter(f => f.startsWith('scene-with-audio-'))
    .map(f => ({ f, mtime: fs.statSync(path.join(outputDir, f)).mtimeMs }))
    .sort((a, b) => a.mtime - b.mtime)
    .map(x => x.f)
  console.log(`[test] ${sceneFiles.length} individual scene files (render order):`)
  const sceneProof = []
  for (let i = 0; i < sceneFiles.length; i++) {
    const scenePath = path.join(outputDir, sceneFiles[i])
    const sceneType = motionScenes[i]?.type ?? '?'
    const sceneProbe = await ffprobeJson(scenePath)
    const sv = sceneProbe.streams.find(s => s.codec_type === 'video')
    const sa = sceneProbe.streams.find(s => s.codec_type === 'audio')
    const pngPath = path.join(OUT_DIR, `theme_brutalist-${i + 1}-${sceneType}.png`)
    await extractFrame(scenePath, 0.3, pngPath)
    console.log(`  [${i + 1}/${sceneFiles.length}] ${sceneType.padEnd(16)} video=${sv.duration}s audio=${sa?.duration ?? 'n/a'}s -> ${pngPath}`)
    sceneProof.push({ index: i + 1, type: sceneType, videoDuration: sv.duration, audioDuration: sa?.duration ?? null, png: pngPath })
  }

  await closeMotionBrowser()
  return { jobId: null, templateId: 'theme_brutalist', finalVideoPath, totalDuration: probe.format.duration, sceneProof, motionScenes }
}

function readAgentFileDirect(agentId, filename) {
  const p = path.join(ROOT, 'data', 'agents', agentId, filename)
  try { return fs.readFileSync(p, 'utf8').trim() } catch { return '' }
}

// ─── main ────────────────────────────────────────────────────────────────

const reuseJobId = process.argv.find(a => a.startsWith('--reuse-job='))?.split('=')[1]

const results = []
results.push(await runGridMonoViaRealPipeline(reuseJobId))
results.push(await runBrutalistViaDirectRender())

console.log(`\n${'='.repeat(72)}\nSUMMARY\n${'='.repeat(72)}`)
for (const r of results) {
  console.log(`${r.templateId}: ${r.finalVideoPath} (${r.totalDuration}s, ${r.sceneProof.length} scenes)`)
}
