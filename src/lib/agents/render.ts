/**
 * Render Agent (12) — reel-only.
 * For each video slot with a videoScript prompt, calls Seedance 2.0,
 * polls until complete, pulls the MP4 into Cloudinary immediately,
 * and stores the Cloudinary URL in the reel slot.
 * Runs after Binder (stage 6), before Slide Design (stage 7).
 *
 * PROVIDER: seedance2.ai  (https://seedance2.ai)
 * KEY ENV:  SEEDANCE2AI_API_KEY  (prefix: sk_live_...)
 * BASE URL: https://api.seedance2.ai
 *
 * CONTRACT (as documented):
 *
 *   SUBMIT
 *   POST /v1/videos/generations
 *   Authorization: Bearer <key>
 *   Body: {
 *     "model": "seedance-2-0",
 *     "input": {
 *       "prompt": string,
 *       "generation_type": "text-to-video",
 *       "duration": number,          // seconds (e.g. 5, 10, 15)
 *       "aspect_ratio": "9:16",
 *       "resolution": "720p",
 *       "generate_audio": boolean,
 *       "watermark": false,
 *       "seed": -1
 *     }
 *   }
 *   Response: { "task_id": string, "status": string, ... }
 *
 *   POLL
 *   GET /v1/tasks/{task_id}
 *   Authorization: Bearer <key>
 *   Response: { "task_id": string, "status": "pending"|"processing"|"completed"|"failed",
 *               "data": { "results": [<mp4_url>] }, "error"?: string }
 *
 *   MP4 URL on completion: response.data.results[0]
 *
 * WEBHOOK HOOK: callback_url field on submit. Not wired here (polling-only for now).
 * To add: pass callback_url to the submit body; your webhook handler reads
 * callbackData.data.results[0] and calls the same Cloudinary upload + slot update.
 *
 * MISSING KEY: throws immediately — does NOT simulate success.
 * FAILED TASK: throws with task_id and error — credits auto-refund on seedance2.ai.
 */

import { v2 as cloudinary } from 'cloudinary'
import { Job, ReelSlot } from '../schemas'
import { writeJob } from '../state'
import { writeJobFile } from '../workspace'
import { getKey, hasCloudinary, cloudinaryCreds } from '../keys'

// ── Constants ─────────────────────────────────────────────────────────────────

const PROVIDER   = 'seedance2.ai'
const BASE_URL   = 'https://api.seedance2.ai'
const MODEL_ID   = 'seedance-2-0'
const GEN_TYPE   = 'text-to-video'
const RESOLUTION = '720p'
const ASPECT     = '9:16'

// Poll: 5 s interval, max 90 attempts = 7.5 min ceiling
const POLL_INTERVAL_MS = 5_000
const POLL_MAX_ATTEMPTS = 90

// ── Cloudinary ────────────────────────────────────────────────────────────────

function configureCloudinary() {
  cloudinary.config(cloudinaryCreds())
}

async function uploadVideoToCloudinary(videoUrl: string, publicId: string): Promise<string> {
  const result = await cloudinary.uploader.upload(videoUrl, {
    public_id:     publicId,
    resource_type: 'video',
    folder:        'pix60/reels',
    overwrite:     true,
  })
  console.log(`[Render] Cloudinary upload done — public_id: ${result.public_id}, url: ${result.secure_url}`)
  return result.secure_url
}

// ── Seedance 2.0 typed shapes ─────────────────────────────────────────────────

interface SubmitBody {
  model: string
  // callback_url?: string   // hook point for webhook mode
  input: {
    prompt: string
    generation_type: string
    duration: number
    aspect_ratio: string
    resolution: string
    generate_audio: boolean
    watermark: boolean
    seed: number
  }
}

interface SubmitResponse {
  taskId?: string   // API returns camelCase
  task_id?: string  // fallback for any legacy shape
  status?: string
  error?: string
  message?: string
  [key: string]: unknown
}

interface PollResponse {
  id?: string       // task id in poll response body
  status?: 'generating' | 'completed' | 'failed' | string
  data?: {
    results?: string[]          // results[0] = MP4 URL on completion
    video_expires_at?: string   // ISO timestamp — URL valid ~14 days
    processing_time?: number
    last_frame_url?: string | null
    [key: string]: unknown
  }
  error?: string
  failed_reason?: string | null
  message?: string
  [key: string]: unknown
}

// ── API calls ─────────────────────────────────────────────────────────────────

function authHeaders(apiKey: string): Record<string, string> {
  return {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type':  'application/json',
  }
}

async function submitTask(apiKey: string, prompt: string, durationSec: number, generateAudio: boolean): Promise<string> {
  const url  = `${BASE_URL}/v1/videos/generations`
  const body: SubmitBody = {
    model: MODEL_ID,
    // callback_url: process.env.SEEDANCE_WEBHOOK_URL,  // wire here when ready
    input: {
      prompt,
      generation_type: GEN_TYPE,
      duration:        durationSec,
      aspect_ratio:    ASPECT,
      resolution:      RESOLUTION,
      generate_audio:  generateAudio,
      watermark:       false,
      seed:            -1,
    },
  }

  console.log(`[Render] POST ${url}`)
  console.log(`[Render] Submit body: ${JSON.stringify(body)}`)

  const resp = await fetch(url, {
    method:  'POST',
    headers: authHeaders(apiKey),
    body:    JSON.stringify(body),
  })

  const data = await resp.json() as SubmitResponse
  console.log(`[Render] Submit response (${resp.status}): ${JSON.stringify(data)}`)

  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(
        `[Render] ${PROVIDER} auth failed (HTTP ${resp.status}). ` +
        `Check SEEDANCE2AI_API_KEY. Response: ${JSON.stringify(data)}`
      )
    }
    throw new Error(
      `[Render] ${PROVIDER} submit failed (HTTP ${resp.status}): ${JSON.stringify(data)}`
    )
  }

  const taskId = data.taskId ?? data.task_id
  if (!taskId) {
    throw new Error(`[Render] ${PROVIDER} submit returned no taskId: ${JSON.stringify(data)}`)
  }

  return taskId
}

async function pollUntilDone(apiKey: string, taskId: string): Promise<{ mp4Url: string; videoExpiresAt: string | undefined }> {
  const url = `${BASE_URL}/v1/tasks/${taskId}`
  console.log(`[Render] Polling ${url}`)

  for (let attempt = 1; attempt <= POLL_MAX_ATTEMPTS; attempt++) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))

    const resp = await fetch(url, { headers: authHeaders(apiKey) })
    const data = await resp.json() as PollResponse
    console.log(`[Render] Poll #${attempt} — status: ${data.status} — raw: ${JSON.stringify(data)}`)

    if (!resp.ok) {
      throw new Error(`[Render] ${PROVIDER} poll HTTP ${resp.status} for task ${taskId}: ${JSON.stringify(data)}`)
    }

    const status = data.status

    if (status === 'completed') {
      const mp4Url = data.data?.results?.[0]
      if (!mp4Url) {
        throw new Error(
          `[Render] ${PROVIDER} task ${taskId} completed but data.results[0] is empty. ` +
          `Full response: ${JSON.stringify(data)}`
        )
      }
      const videoExpiresAt = data.data?.video_expires_at
      console.log(`[Render] Task ${taskId} completed — mp4: ${mp4Url} — expires: ${videoExpiresAt ?? 'unknown'}`)
      return { mp4Url, videoExpiresAt }
    }

    if (status === 'failed') {
      throw new Error(
        `[Render] ${PROVIDER} task ${taskId} failed. ` +
        `Credits auto-refunded. Error: ${data.failed_reason ?? data.error ?? data.message ?? JSON.stringify(data)}`
      )
    }

    // generating — keep waiting
  }

  throw new Error(
    `[Render] ${PROVIDER} task ${taskId} did not reach 'completed' after ` +
    `${POLL_MAX_ATTEMPTS} polls (${(POLL_MAX_ATTEMPTS * POLL_INTERVAL_MS) / 1000}s). ` +
    `Check ${PROVIDER} dashboard for task status.`
  )
}

// ── Main agent ────────────────────────────────────────────────────────────────

export async function runRender(job: Job): Promise<Partial<Job>> {
  console.log('[Render] Starting render agent')

  const slots      = job.reelSlots ?? []
  // Skip upload slots — they already have clipUrl set; Seedance is not called for them
  const videoSlots = slots.filter(s => s.mediaType === 'video' && s.videoScript && s.source !== 'upload')

  if (videoSlots.length === 0) {
    console.log('[Render] No video slots with scripts — skipping')
    return {}
  }

  // Hard-fail on missing key — do not fake success
  const apiKey = getKey('SEEDANCE2AI_API_KEY')
  if (!apiKey) {
    throw new Error(
      `[Render] Set SEEDANCE2AI_API_KEY in Settings → AI. ` +
      `Provider: ${PROVIDER}.`
    )
  }

  // Cloudinary is required to persist the clip before the source URL expires
  if (!hasCloudinary()) {
    throw new Error(
      `[Render] Set the Cloudinary keys in Settings → Publishing (cloud name / API key / ` +
      `API secret). Required to persist ${PROVIDER} clips before source URLs expire.`
    )
  }
  configureCloudinary()

  const updatedSlots: ReelSlot[] = [...slots]
  const renderLog: Array<{
    slideId:   number
    taskId:    string
    mp4Source: string
    clipUrl:   string
  }> = []

  for (const slot of videoSlots) {
    console.log(`[Render] ── Slide ${slot.slideId}: generating clip (${slot.durationSec}s, audio=${slot.audio}) ──`)

    // 1. Submit task
    // Hard clamp: never send >30s to Seedance regardless of client-reported durationSec.
    // Primary safety guard — schema + UI also enforce this, but duration is client-reported and untrusted.
    const clampedDuration = Math.min(slot.durationSec, 30)
    const taskId = await submitTask(apiKey, slot.videoScript!, clampedDuration, slot.audio)
    console.log(`[Render] Task submitted: ${taskId}`)

    // Persist task_id immediately so a crash/restart can resume or diagnose
    const idx = updatedSlots.findIndex(s => s.slideId === slot.slideId)
    if (idx >= 0) {
      updatedSlots[idx] = { ...updatedSlots[idx], seedanceTaskId: taskId }
      writeJob({ ...job, reelSlots: updatedSlots })
    }

    // 2. Poll until completed
    const { mp4Url: mp4Source, videoExpiresAt } = await pollUntilDone(apiKey, taskId)

    // 3. Upload to Cloudinary immediately (source URL expires ~14 days)
    const publicId = `${job.id}/reel_slide_${String(slot.slideId).padStart(2, '0')}`
    const clipUrl  = await uploadVideoToCloudinary(mp4Source, publicId)

    if (idx >= 0) {
      updatedSlots[idx] = { ...updatedSlots[idx], clipUrl, videoExpiresAt }
    }

    renderLog.push({ slideId: slot.slideId, taskId, mp4Source, clipUrl })
    console.log(`[Render] Slide ${slot.slideId} done — Cloudinary: ${clipUrl}`)
  }

  // Write render log for audit / debugging
  writeJobFile(job.id, 'render-log.json', JSON.stringify({
    provider:   PROVIDER,
    model:      MODEL_ID,
    renderedAt: new Date().toISOString(),
    clips:      renderLog,
  }, null, 2))

  console.log(`[Render] All ${renderLog.length} clip(s) rendered and uploaded`)

  const updatedJob: Partial<Job> = { reelSlots: updatedSlots }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
