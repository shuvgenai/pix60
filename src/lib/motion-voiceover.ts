// src/lib/motion-voiceover.ts
// Phase 2 — ElevenLabs narration + mux into Phase 1's silent motion-renderer output.
// Sibling to motion-renderer.ts. Does not modify its scene-rendering functions.
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import {
  runFfmpeg,
  renderStaticScene,
  renderCtaScene,
  renderScrollScene,
  renderCoverScene,
  renderPromptCardScene,
  renderScreenshotEmbedScene,
  type StaticSceneContent,
  type CtaSceneContent,
  type ScrollSceneContent,
  type CoverSceneContent,
  type PromptCardSceneContent,
  type ScreenshotEmbedSceneContent,
  type MotionSceneRenderContext,
} from './motion-renderer.ts'
import type { MotionTemplateSpec } from './motion-templates/types'
import { getKey } from './keys/index.ts'

const ELEVENLABS_BASE = 'https://api.elevenlabs.io/v1'
const DEFAULT_MODEL_ID = 'eleven_turbo_v2_5'

// ─── ffprobe helper ────────────────────────────────────────────────────────

export function probeDurationSec(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ])
    let out = ''
    let stderr = ''
    proc.stdout.on('data', (d) => { out += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (code === 0) resolve(parseFloat(out.trim()))
      else reject(new Error(`ffprobe exited ${code}: ${stderr.slice(-2000)}`))
    })
  })
}

// ─── ElevenLabs TTS ────────────────────────────────────────────────────────

export interface NarrationAudio {
  path: string
  durationSec: number
  bytes: number
}

export async function synthesizeNarration(text: string, outputDir: string): Promise<NarrationAudio> {
  const apiKey = getKey('ELEVENLABS_API_KEY')
  const voiceId = getKey('ELEVENLABS_VOICE_ID')
  if (!apiKey) {
    throw new Error('[MotionVoiceover] Set ELEVENLABS_API_KEY in Settings → AI.')
  }
  if (!voiceId) {
    throw new Error('[MotionVoiceover] Set ELEVENLABS_VOICE_ID in Settings → AI.')
  }

  const voiceSettings = { stability: 0.5, similarity_boost: 0.75 }
  const hash = crypto
    .createHash('sha256')
    .update(text + voiceId + DEFAULT_MODEL_ID + JSON.stringify(voiceSettings))
    .digest('hex')
    .slice(0, 16)
  const audioPath = path.join(outputDir, `scene-audio-${hash}.mp3`)

  try {
    await fs.access(audioPath)
    console.log(`[MotionVoiceover] TTS cache hit ${hash}`)
    const durationSec = await probeDurationSec(audioPath)
    const bytes = (await fs.stat(audioPath)).size
    return { path: audioPath, durationSec, bytes }
  } catch {
    // cache miss — fall through to synth
  }

  console.log(`[MotionVoiceover] TTS synth ${hash}`)
  const url = `${ELEVENLABS_BASE}/text-to-speech/${voiceId}`
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      'Accept': 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: DEFAULT_MODEL_ID,
      voice_settings: voiceSettings,
    }),
  })

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '')
    if (resp.status === 401) {
      throw new Error(`[MotionVoiceover] ElevenLabs auth failed (401). Check ELEVENLABS_API_KEY. Body: ${errBody.slice(0, 500)}`)
    }
    throw new Error(`[MotionVoiceover] ElevenLabs TTS failed (HTTP ${resp.status}): ${errBody.slice(0, 500)}`)
  }

  await fs.mkdir(outputDir, { recursive: true })
  const buf = Buffer.from(await resp.arrayBuffer())
  const tmpPath = `${audioPath}.tmp`
  await fs.writeFile(tmpPath, buf)
  await fs.rename(tmpPath, audioPath)

  const durationSec = await probeDurationSec(audioPath)
  return { path: audioPath, durationSec, bytes: buf.byteLength }
}

// ─── duration conform + mux ────────────────────────────────────────────────

// Trims or pads (frozen last frame) a silent video to exactly targetDurationSec.
// Used for scroll scenes, whose natural duration is content-driven and may not
// match the narration audio length.
export async function conformVideoToDuration(
  videoPath: string,
  targetDurationSec: number,
  outputDir: string,
): Promise<string> {
  const currentDurationSec = await probeDurationSec(videoPath)
  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const outPath = path.join(outputDir, `scene-conformed-${suffix}.mp4`)

  if (currentDurationSec >= targetDurationSec) {
    await runFfmpeg(['-i', videoPath, '-t', String(targetDurationSec), '-c', 'copy', outPath])
  } else {
    const padSec = targetDurationSec - currentDurationSec
    await runFfmpeg([
      '-i', videoPath,
      '-vf', `tpad=stop_mode=clone:stop_duration=${padSec.toFixed(3)}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
      '-t', String(targetDurationSec),
      outPath,
    ])
  }
  return outPath
}

export async function muxSceneAudio(
  silentVideoPath: string,
  audioPath: string,
  outputDir: string,
): Promise<string> {
  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const outPath = path.join(outputDir, `scene-with-audio-${suffix}.mp4`)
  // No -shortest here: the video duration is already conformed to be >= the
  // narration duration (roundUpToFrameBoundary for static/cta, tpad/trim for
  // scroll) before this runs. -shortest would clip the copied video stream
  // back down to the (shorter) audio stream, silently undoing that conform —
  // this was the actual cause of a truncation bug found during Phase 2 review.
  await runFfmpeg([
    '-i', silentVideoPath,
    '-i', audioPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    outPath,
  ])
  return outPath
}

// ─── per-scene-type orchestration ──────────────────────────────────────────

export interface NarratedSceneResult {
  finalPath: string
  narration: NarrationAudio
  silentVideoPath: string
}

// Static/CTA scenes render at a fixed 30fps and take a whole-second-ish
// durationSec that ffmpeg quantizes down to whole frames (e.g. -t 10.588 at
// 30fps encodes 315 frames = 10.500s, truncating below the narration length).
// Round the target duration UP to the nearest frame boundary so the video
// stream always covers the full audio stream, never falls short of it.
function roundUpToFrameBoundary(durationSec: number, fps = 30): number {
  return Math.ceil(durationSec * fps) / fps
}

export async function renderStaticSceneWithNarration(
  spec: MotionTemplateSpec,
  content: StaticSceneContent,
  narrationText: string,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<NarratedSceneResult> {
  const narration = await synthesizeNarration(narrationText, outputDir)
  const durationSec = roundUpToFrameBoundary(narration.durationSec)
  const silentVideoPath = await renderStaticScene(spec, content, durationSec, outputDir, context)
  const finalPath = await muxSceneAudio(silentVideoPath, narration.path, outputDir)
  return { finalPath, narration, silentVideoPath }
}

export async function renderCtaSceneWithNarration(
  spec: MotionTemplateSpec,
  content: CtaSceneContent,
  narrationText: string,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<NarratedSceneResult> {
  const narration = await synthesizeNarration(narrationText, outputDir)
  // renderCtaScene's duration comes from spec.composition.cta.holdSec — override
  // with the real narration length (rounded up to a frame boundary) by passing
  // a spec clone with holdSec swapped.
  const conformedSpec: MotionTemplateSpec = {
    ...spec,
    composition: { ...spec.composition, cta: { ...spec.composition.cta, holdSec: roundUpToFrameBoundary(narration.durationSec) } },
  }
  const silentVideoPath = await renderCtaScene(conformedSpec, content, outputDir, context)
  const finalPath = await muxSceneAudio(silentVideoPath, narration.path, outputDir)
  return { finalPath, narration, silentVideoPath }
}

export async function renderCoverSceneWithNarration(
  spec: MotionTemplateSpec,
  content: CoverSceneContent,
  narrationText: string,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<NarratedSceneResult> {
  const narration = await synthesizeNarration(narrationText, outputDir)
  const durationSec = roundUpToFrameBoundary(narration.durationSec)
  const silentVideoPath = await renderCoverScene(spec, content, durationSec, outputDir, context)
  const finalPath = await muxSceneAudio(silentVideoPath, narration.path, outputDir)
  return { finalPath, narration, silentVideoPath }
}

export async function renderPromptCardSceneWithNarration(
  spec: MotionTemplateSpec,
  content: PromptCardSceneContent,
  narrationText: string,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<NarratedSceneResult> {
  const narration = await synthesizeNarration(narrationText, outputDir)
  const durationSec = roundUpToFrameBoundary(narration.durationSec)
  const silentVideoPath = await renderPromptCardScene(spec, content, durationSec, outputDir, context)
  const finalPath = await muxSceneAudio(silentVideoPath, narration.path, outputDir)
  return { finalPath, narration, silentVideoPath }
}

export async function renderScreenshotEmbedSceneWithNarration(
  spec: MotionTemplateSpec,
  content: ScreenshotEmbedSceneContent,
  narrationText: string,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<NarratedSceneResult> {
  const narration = await synthesizeNarration(narrationText, outputDir)
  const durationSec = roundUpToFrameBoundary(narration.durationSec)
  const silentVideoPath = await renderScreenshotEmbedScene(spec, content, durationSec, outputDir, context)
  const finalPath = await muxSceneAudio(silentVideoPath, narration.path, outputDir)
  return { finalPath, narration, silentVideoPath }
}

export async function renderScrollSceneWithNarration(
  spec: MotionTemplateSpec,
  content: ScrollSceneContent,
  narrationText: string,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<NarratedSceneResult & { naturalDurationSec: number }> {
  const narration = await synthesizeNarration(narrationText, outputDir)
  const { path: naturalPath, durationSec: naturalDurationSec } = await renderScrollScene(
    spec, content, spec.composition.scroll.pxPerSec, outputDir, context,
  )
  const conformedPath = Math.abs(naturalDurationSec - narration.durationSec) < 0.05
    ? naturalPath
    : await conformVideoToDuration(naturalPath, narration.durationSec, outputDir)
  const finalPath = await muxSceneAudio(conformedPath, narration.path, outputDir)
  return { finalPath, narration, silentVideoPath: naturalPath, naturalDurationSec }
}
