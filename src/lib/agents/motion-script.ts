/**
 * Motion Script Agent (13) — motion_deck-only.
 * Takes the Content agent's real slide copy (job.scripts[0].slides) and the
 * chosen motion template's sceneSequence/composition timings, and writes
 * per-scene narration text sized for static/scroll/cta hold durations.
 * Runs after Content agent (stage 5), before Binder (stage 6).
 * The existing Content/Script agent and video-script.ts are NOT modified.
 * 'clip' scenes are skipped — no clip renderer exists yet (pre-existing
 * Phase 1 gap, see scripts/test-motion-assemble.mjs header comment).
 */

import { Job, MotionScene } from '../schemas'
import { MOTION_TEMPLATES, DEFAULT_MOTION_TEMPLATE } from '../motion-templates'
import type { MotionSceneType } from '../motion-templates/types'
import { callSonnet, extractJSON } from '../claude'
import { readJob, writeJob } from '../state'
import { writeJobFile } from '../workspace'
import { loadAgentPrompt } from './load-agent-prompt'

const FALLBACK_SYSTEM = `You are the Motion Script Agent for a Motion Deck pipeline.
Your job: write short voiceover narration for each scene in a vertical motion video.
Narration must sound spoken aloud, not read off a slide — natural, punchy, no markdown, no asterisks.
Each scene has a target duration; write narration whose word count fits that duration at
roughly 2.5 spoken words per second. Static and CTA scenes are short/punchy. Scroll scenes
are longer-form, explaining or listing detail.
Output must be valid JSON.`

// Words-per-second budget used to size narration length to a scene's hold duration.
const WORDS_PER_SEC = 2.5

// Scroll scenes have no fixed hold (video conforms to whatever narration length comes back) —
// use a reasonable longform default so narration isn't absurdly short or long.
const SCROLL_TARGET_SEC = 15

// motion-voiceover.ts always conforms each scene's rendered length to the REAL TTS
// narration audio duration (by design — see its muxSceneAudio comment on the prior
// truncation bug). wordBudget above is only ever a soft prompt instruction with no
// enforcement, so narration can freely balloon past target and silently drag the
// final video far past its intended runtime. These two constants gate the fix:
// tolerate a bit of overage, then regenerate once, then truncate as a last resort.
const BUDGET_TOLERANCE = 1.2 // allow up to 20% over wordBudget before intervening
const MAX_REGEN_ATTEMPTS = 1

interface MotionScriptOutput {
  scenes: Array<{
    sceneId: number
    type: MotionSceneType
    content: Record<string, string>
    narration: string
  }>
}

function targetDurationFor(type: MotionSceneType, composition: ReturnType<typeof pickTemplate>['composition']): number {
  if (type === 'static' || type === 'cover' || type === 'prompt-card' || type === 'screenshot-embed') return composition.static.holdSec
  if (type === 'cta') return composition.cta.holdSec
  return SCROLL_TARGET_SEC
}

function pickTemplate(motionTemplateId: string | null | undefined) {
  if (motionTemplateId && MOTION_TEMPLATES[motionTemplateId]) return MOTION_TEMPLATES[motionTemplateId]
  return DEFAULT_MOTION_TEMPLATE
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

// Splits on sentence-ending punctuation, never inside a sentence — used so the
// truncation fallback can never cut narration mid-sentence (the exact failure
// mode the -shortest bug fix in motion-voiceover.ts was designed to avoid).
function splitSentences(text: string): string[] {
  const matches = text.match(/[^.!?]+[.!?]+(?:\s+|$)/g)
  if (matches && matches.length > 0) return matches.map(s => s.trim()).filter(Boolean)
  return [text.trim()]
}

// Keeps whole sentences up to maxWords. Never returns fewer than one sentence,
// even if that single sentence alone exceeds maxWords — a slight overage beats
// a fragment.
function truncateToSentenceBoundary(text: string, maxWords: number): string {
  const sentences = splitSentences(text)
  const kept: string[] = []
  let wordCount = 0
  for (const sentence of sentences) {
    const sentenceWords = countWords(sentence)
    if (kept.length > 0 && wordCount + sentenceWords > maxWords) break
    kept.push(sentence)
    wordCount += sentenceWords
  }
  return kept.length > 0 ? kept.join(' ') : sentences[0]
}

// Same source material used to brief the original per-scene narration — reused
// here so the corrective regeneration prompt stays grounded in real content
// instead of just "make it shorter".
function sourceContextFor(
  type: MotionSceneType,
  hookSlide: { title: string; copy: string },
  ctaSlide: { title: string; copy: string },
  bodySlides: Array<{ title: string; copy: string }>,
  topic: string,
): string {
  if (type === 'scroll') {
    return `source headline: "${hookSlide.title}", source longform: "${bodySlides.map(s => `${s.title}: ${s.copy}`).join(' | ')}"`
  }
  if (type === 'cta') return `source offer: "${ctaSlide.copy}"`
  if (type === 'prompt-card') return `source topic: "${topic}", source body: "${hookSlide.copy}"`
  return `source headline: "${hookSlide.title}", source body: "${hookSlide.copy}"`
}

function buildCorrectiveNarrationPrompt(
  sceneId: number,
  type: MotionSceneType,
  sourceContext: string,
  previousNarration: string,
  actualWords: number,
  wordBudget: number,
  targetDurationSec: number,
): string {
  return `Your previous narration for scene ${sceneId} (${type}) came back at ${actualWords} words — that's over the ~${wordBudget}-word budget for a ${targetDurationSec}s scene (~2.5 spoken words/sec).

Previous narration: "${previousNarration}"

Rewrite it tighter — aim for ${wordBudget} words or fewer. Keep the same meaning and energy, still natural spoken narration, not clipped or robotic. ${sourceContext}

Return ONLY valid JSON: { "narration": "..." }`
}

async function regenerateNarration(systemPrompt: string, prompt: string): Promise<string | null> {
  try {
    const response = await callSonnet(systemPrompt, prompt)
    const parsed = extractJSON<{ narration?: string }>(response)
    return parsed.narration ?? null
  } catch (err) {
    console.warn(`[MotionScript] Narration regeneration call failed: ${err}`)
    return null
  }
}

export async function runMotionScript(job: Job): Promise<Partial<Job>> {
  console.log('[MotionScript] Starting motion script agent')

  const slides = job.scripts?.[0]?.slides ?? []
  if (slides.length === 0) {
    console.log('[MotionScript] No slide copy from Content agent — skipping')
    return {}
  }

  const template = pickTemplate(job.motionTemplateId)
  const hasUserImage = Array.isArray(job.userImageUrls) && job.userImageUrls.length > 0
  const sceneTypes: MotionSceneType[] = template.sceneSequence.filter(t =>
    t !== 'clip' && (t !== 'screenshot-embed' || hasUserImage)
  )

  if (sceneTypes.length === 0) {
    console.log('[MotionScript] Template has no usable scene types — skipping')
    return {}
  }

  const hookSlide = slides.find(s => s.type === 'hook') ?? slides[0]
  const ctaSlide = slides.find(s => s.type === 'cta') ?? slides[slides.length - 1]
  const bodySlides = slides.filter(s => s.type === 'content')

  const sceneBriefs = sceneTypes.map((type, idx) => {
    const sceneId = idx + 1
    const targetDurationSec = targetDurationFor(type, template.composition)
    const wordBudget = Math.round(targetDurationSec * WORDS_PER_SEC)
    if (type === 'static') {
      return `sceneId: ${sceneId}, type: static, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source headline: "${hookSlide.title}", source body: "${hookSlide.copy}"`
    }
    if (type === 'scroll') {
      const longform = bodySlides.map(s => `${s.title}: ${s.copy}`).join(' | ')
      return `sceneId: ${sceneId}, type: scroll, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source headline: "${hookSlide.title}", source longform: "${longform}"`
    }
    if (type === 'cta') {
      return `sceneId: ${sceneId}, type: cta, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source offer: "${ctaSlide.copy}"`
    }
    if (type === 'cover') {
      return `sceneId: ${sceneId}, type: cover, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source headline: "${hookSlide.title}"`
    }
    if (type === 'prompt-card') {
      return `sceneId: ${sceneId}, type: prompt-card, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source topic: "${job.topic}", source body: "${hookSlide.copy}"`
    }
    // screenshot-embed — Claude writes only the headline; imagePath is injected
    // below from job.userImageUrls, never generated by the model.
    return `sceneId: ${sceneId}, type: screenshot-embed, targetDurationSec: ${targetDurationSec}, wordBudget: ~${wordBudget}, source headline: "${hookSlide.title}"`
  }).join('\n')

  const systemPrompt = loadAgentPrompt('motion-script', FALLBACK_SYSTEM)

  const userPrompt = `Topic: ${job.topic}

Write narration + scene content for each of these Motion Deck scenes:
${sceneBriefs}

For each scene return "content" matching its type:
- static: { "headline": "...", "body": "..." }
- scroll: { "headline": "...", "longformText": "..." }
- cta: { "commentTriggerKeyword": "one short word/phrase to comment for the offer", "offerLine": "..." }
- cover: { "headline": "..." }
- prompt-card: { "commandTag": "a short slash-command-style tag, e.g. /generate", "promptText": "a short imagined prompt or command that plausibly produced this content" }
- screenshot-embed: { "headline": "...", "commandTag": "a short slash-command-style tag identifying the screenshot, e.g. /result", "caption": "a one-line caption for the embedded image" } — do NOT include imagePath, it is added separately

Return JSON:
{
  "scenes": [
    { "sceneId": 1, "type": "static", "content": { "headline": "...", "body": "..." }, "narration": "..." }
  ]
}`

  const response = await callSonnet(systemPrompt, userPrompt)
  const parsed = extractJSON<MotionScriptOutput>(response)

  // Word-budget enforcement — closes the gap where wordBudget was only ever a
  // soft prompt suggestion. motion-voiceover.ts always conforms scene video
  // length to real TTS narration duration, so an unchecked overage here
  // silently drags the final rendered video past its intended runtime.
  for (const scene of parsed.scenes) {
    const targetDurationSec = targetDurationFor(scene.type, template.composition)
    const wordBudget = Math.round(targetDurationSec * WORDS_PER_SEC)
    const threshold = Math.ceil(wordBudget * BUDGET_TOLERANCE)
    const actualWords = countWords(scene.narration)

    if (actualWords <= threshold) continue

    console.log(`[MotionScript] Scene ${scene.sceneId} (${scene.type}) narration ${actualWords}w vs budget ${wordBudget}w (threshold ${threshold}w) — over budget`)

    let corrected: string | null = null
    for (let attempt = 1; attempt <= MAX_REGEN_ATTEMPTS; attempt++) {
      const sourceContext = sourceContextFor(scene.type, hookSlide, ctaSlide, bodySlides, job.topic ?? '')
      const prompt = buildCorrectiveNarrationPrompt(scene.sceneId, scene.type, sourceContext, scene.narration, actualWords, wordBudget, targetDurationSec)
      const candidate = await regenerateNarration(systemPrompt, prompt)
      if (candidate && countWords(candidate) <= threshold) {
        corrected = candidate
        break
      }
      if (candidate) {
        console.log(`[MotionScript] Scene ${scene.sceneId} regen attempt ${attempt} still over budget (${countWords(candidate)}w)`)
      }
    }

    if (corrected) {
      console.log(`[MotionScript] Scene ${scene.sceneId} narration regenerated: ${actualWords}w → ${countWords(corrected)}w`)
      scene.narration = corrected
    } else {
      const truncated = truncateToSentenceBoundary(scene.narration, threshold)
      console.log(`[MotionScript] Scene ${scene.sceneId} regeneration didn't land within budget — truncated at sentence boundary: ${actualWords}w → ${countWords(truncated)}w`)
      scene.narration = truncated
    }
  }

  const motionScenes: MotionScene[] = parsed.scenes.map(s => ({
    sceneId: s.sceneId,
    // sceneTypes upstream already excludes 'clip' (unsupported, no renderer) —
    // narrow the cast accordingly.
    type: s.type as 'static' | 'scroll' | 'cta' | 'cover' | 'prompt-card' | 'screenshot-embed',
    // screenshot-embed's imagePath always comes from job data, never from Claude —
    // the model has no way to know a real file path.
    content: s.type === 'screenshot-embed'
      ? { ...s.content, imagePath: job.userImageUrls![0] }
      : s.content,
    narration: s.narration,
    targetDurationSec: targetDurationFor(s.type, template.composition),
  }))

  writeJobFile(job.id, 'motion-scripts.json', JSON.stringify({
    topic: job.topic,
    motionTemplateId: template.id,
    scenes: motionScenes,
  }, null, 2))

  console.log(`[MotionScript] Wrote ${motionScenes.length} scene narration(s)`)

  const fresh = readJob(job.id) ?? job
  writeJob({ ...fresh, motionTemplateId: template.id, motionScenes })

  return {}
}
