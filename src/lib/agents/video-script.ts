/**
 * Video Script Agent (11) — reel-only.
 * For each video slot in job.reelSlots, writes a Seedance 2.0 prompt block
 * (visual scene description, motion, mood, subject, duration hint).
 * Runs after Content agent (stage 5), before Binder (stage 6).
 * The existing Content/Script agent is NOT modified.
 */

import { Job, ReelSlot } from '../schemas'
import { callSonnet, extractJSON } from '../claude'
import { readJob, writeJob } from '../state'
import { writeJobFile } from '../workspace'
import { loadAgentPrompt } from './load-agent-prompt'

const FALLBACK_SYSTEM = `You are the Video Script Agent for a Reel Carousel pipeline.
Your job: for each video slide, write one Seedance 2.0 generation prompt.
A Seedance prompt is a short, vivid visual scene description (2-4 sentences) that specifies:
- Subject and action (what is happening)
- Visual style (cinematic, motion graphics, abstract, etc.)
- Camera motion (push in, pull back, slow pan, static, etc.)
- Mood and lighting
- Duration hint (10-30 seconds)
Keep each prompt under 120 words. Output must be valid JSON.`

interface VideoScriptOutput {
  prompts: Array<{ slideId: number; prompt: string }>
}

export async function runVideoScript(job: Job): Promise<Partial<Job>> {
  console.log('[VideoScript] Starting video script agent')

  const slots = job.reelSlots ?? []
  const videoSlots = slots.filter(s => s.mediaType === 'video')

  if (videoSlots.length === 0) {
    console.log('[VideoScript] No video slots — skipping')
    return {}
  }

  const slides = job.scripts?.[0]?.slides ?? []

  const systemPrompt = loadAgentPrompt('video-script', FALLBACK_SYSTEM)

  const slotDescriptions = videoSlots.map(slot => {
    const slide = slides.find(s => s.id === slot.slideId)
    return `slideId: ${slot.slideId}, title: "${slide?.title ?? ''}", copy: "${slide?.copy ?? ''}", duration: ${slot.durationSec}s, audio: ${slot.audio}`
  }).join('\n')

  const userPrompt = `Topic: ${job.topic}

Write a Seedance 2.0 video generation prompt for each of these video slides:
${slotDescriptions}

Return JSON:
{
  "prompts": [
    { "slideId": 1, "prompt": "Cinematic push-in on a smartphone screen showing a calendar app..." }
  ]
}`

  const response = await callSonnet(systemPrompt, userPrompt)
  const parsed = extractJSON<VideoScriptOutput>(response)

  // Write sidecar file
  writeJobFile(job.id, 'video-scripts.json', JSON.stringify({
    topic: job.topic,
    prompts: parsed.prompts,
  }, null, 2))

  console.log(`[VideoScript] Wrote ${parsed.prompts.length} video script prompt(s)`)

  // Fresh read before writing — preserves upload fields (clipUrl, source, uploadedVideoUrl)
  // that saveReelSlots may have persisted to disk during the AI call.
  const fresh = readJob(job.id) ?? job
  const mergedSlots: ReelSlot[] = (fresh.reelSlots ?? slots).map(slot => {
    const found = parsed.prompts.find(p => p.slideId === slot.slideId)
    return found ? { ...slot, videoScript: found.prompt } : slot
  })
  writeJob({ ...fresh, reelSlots: mergedSlots })

  // Return {} — disk already has the correct merged state.
  // Returning reelSlots here would let the orchestrator's post-agent merge apply
  // stale data (from the original job snapshot) over whatever fresh wrote above.
  return {}
}
