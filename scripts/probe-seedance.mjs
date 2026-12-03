/**
 * probe-seedance.mjs — one-shot Seedance2.ai API probe.
 * Submits a 5s 9:16 generation, polls to completion,
 * writes every raw poll tick to scripts/probe-result.json.
 * DO NOT DELETE. DO NOT UPLOAD TO CLOUDINARY. DO NOT TOUCH INSTAGRAM.
 *
 * Usage:
 *   node --env-file=.env.local scripts/probe-seedance.mjs
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RESULT_FILE = path.join(__dirname, 'probe-result.json')

// ── Config (must match render.ts exactly) ────────────────────────────────────
const BASE_URL  = 'https://api.seedance2.ai'
const MODEL_ID  = 'seedance-2-0'
const GEN_TYPE  = 'text-to-video'
const ASPECT    = '9:16'
const RESOLUTION = '720p'
const POLL_INTERVAL_MS  = 5_000
const POLL_MAX_ATTEMPTS = 90

// ── Key check ────────────────────────────────────────────────────────────────
const apiKey = process.env.SEEDANCE2AI_API_KEY
if (!apiKey) {
  console.error('[probe] SEEDANCE2AI_API_KEY not set. Run with: node --env-file=.env.local scripts/probe-seedance.mjs')
  process.exit(1)
}
console.log('[probe] Key loaded (prefix:', apiKey.slice(0, 8) + '…)')

// ── Output helpers ────────────────────────────────────────────────────────────
const result = {
  startedAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  submitRequest: null,
  submitResponse: null,
  submitHttpStatus: null,
  taskId: null,
  pollTicks: [],       // full raw JSON for every poll
  summary: null,       // filled on completion or failure
}

function save() {
  fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8')
}

function authHeaders() {
  return {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type':  'application/json',
  }
}

// ── Submit ────────────────────────────────────────────────────────────────────
const submitUrl = `${BASE_URL}/v1/videos/generations`
const submitBody = {
  model: MODEL_ID,
  input: {
    prompt:           'Cinematic close-up of a glowing blue circuit board with data streams flowing across it. Slow push-in. Dark studio, blue accent lighting. Abstract tech mood. 5 seconds.',
    generation_type:  GEN_TYPE,
    duration:         5,
    aspect_ratio:     ASPECT,
    resolution:       RESOLUTION,
    generate_audio:   false,
    watermark:        false,
    seed:             -1,
  },
}

result.submitRequest = { url: submitUrl, body: submitBody }
save()

console.log('[probe] Submitting to', submitUrl)
const submitResp = await fetch(submitUrl, {
  method:  'POST',
  headers: authHeaders(),
  body:    JSON.stringify(submitBody),
})

const submitData = await submitResp.json()
result.submitHttpStatus = submitResp.status
result.submitResponse   = submitData
save()

console.log('[probe] Submit HTTP', submitResp.status, JSON.stringify(submitData))

if (!submitResp.ok) {
  result.summary = { outcome: 'submit_failed', httpStatus: submitResp.status, response: submitData }
  save()
  console.error('[probe] Submit failed — see probe-result.json')
  process.exit(1)
}

// Accept both camelCase and snake_case task ID shapes
const taskId = submitData.taskId ?? submitData.task_id ?? null
if (!taskId) {
  result.summary = { outcome: 'no_task_id', response: submitData }
  save()
  console.error('[probe] No taskId in submit response — see probe-result.json')
  process.exit(1)
}

result.taskId = taskId
save()
console.log('[probe] taskId:', taskId)

// ── Poll ──────────────────────────────────────────────────────────────────────
const pollUrl = `${BASE_URL}/v1/tasks/${taskId}`
console.log('[probe] Polling', pollUrl)

for (let attempt = 1; attempt <= POLL_MAX_ATTEMPTS; attempt++) {
  await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))

  const pollResp = await fetch(pollUrl, { headers: authHeaders() })
  const pollData = await pollResp.json()

  const tick = {
    attempt,
    timestamp:  new Date().toISOString(),
    httpStatus: pollResp.status,
    rawResponse: pollData,          // full raw JSON — this is what MEMORY.md said was unconfirmed
  }
  result.pollTicks.push(tick)
  save()  // write after every tick

  console.log(`[probe] Poll #${attempt} HTTP ${pollResp.status} — status: ${pollData.status ?? '?'}`)

  if (!pollResp.ok) {
    result.summary = { outcome: 'poll_http_error', attempt, httpStatus: pollResp.status, response: pollData }
    save()
    console.error('[probe] Poll HTTP error — see probe-result.json')
    process.exit(1)
  }

  const status = pollData.status

  if (status === 'completed') {
    // Walk every plausible MP4 field path and record which ones are populated
    const candidates = {
      'data.results[0]':          pollData.data?.results?.[0]          ?? null,
      'data.result':              pollData.data?.result                 ?? null,
      'data.video_url':           pollData.data?.video_url              ?? null,
      'data.url':                 pollData.data?.url                    ?? null,
      'result':                   pollData.result                       ?? null,
      'output':                   pollData.output                       ?? null,
      'output[0]':                Array.isArray(pollData.output) ? pollData.output[0] ?? null : null,
      'video_url':                pollData.video_url                    ?? null,
      'url':                      pollData.url                          ?? null,
    }

    const populatedFields = Object.entries(candidates)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => ({ field: k, value: v }))

    result.summary = {
      outcome:        'completed',
      attempt,
      taskId,
      mp4Candidates:  candidates,
      populatedMp4Fields: populatedFields,
      video_expires_at:   pollData.data?.video_expires_at ?? null,
      finalPollHttpStatus: pollResp.status,
    }
    save()

    console.log('[probe] COMPLETED. Summary written to probe-result.json.')
    console.log('[probe] Populated MP4 fields:', populatedFields.map(f => f.field).join(', ') || 'NONE')
    console.log('[probe] video_expires_at:', pollData.data?.video_expires_at ?? 'NOT FOUND')
    process.exit(0)
  }

  if (status === 'failed') {
    result.summary = {
      outcome:      'task_failed',
      attempt,
      taskId,
      failed_reason: pollData.failed_reason ?? null,
      error:         pollData.error         ?? null,
      message:       pollData.message       ?? null,
      rawResponse:   pollData,
    }
    save()
    console.error('[probe] Task failed — see probe-result.json')
    process.exit(1)
  }
}

result.summary = {
  outcome: 'timeout',
  taskId,
  attempts: POLL_MAX_ATTEMPTS,
}
save()
console.error('[probe] Timed out — see probe-result.json')
process.exit(1)
