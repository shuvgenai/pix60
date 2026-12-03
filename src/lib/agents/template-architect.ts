/**
 * Template Architect — OFF-PATH agent.
 * Reads job.scripts[selectedScriptId].slides + job.format and calls Claude
 * to emit a deck spec (deck_pattern + per-slide layout).
 * NOT wired into the live pipeline — invoked only via POST /api/jobs/[id]/template-spec.
 * Slide Design does NOT read templateSpec until a later gated phase.
 */

import { Job } from '../schemas'
import { callSonnet, extractJSON } from '../claude'
import { loadAgentPrompt } from './load-agent-prompt'

// Fallback system prompt (used when SOUL.md + AGENTS.md are both absent/empty)
const FALLBACK_SYSTEM = `You are the Template Architect for an Instagram carousel pipeline.
Given a carousel script and format, emit ONE JSON deck spec choosing the best deck_pattern
and per-slide layout from the layout library. Output JSON only — no prose, no code fences.`

export interface TemplateSpec {
  format: 'carousel' | 'reel'
  deck_pattern: string
  rationale: string
  slide_count: number
  slides: Array<{
    position: number
    role: 'hook' | 'body' | 'cta'
    layout: string
    media_type: 'IMAGE' | 'VIDEO'
    intent: string
  }>
}

export async function runTemplateArchitect(job: Job): Promise<TemplateSpec> {
  const selectedScript = job.scripts?.find(s => s.id === job.selectedScriptId)
  if (!selectedScript) {
    throw new Error('[TemplateArchitect] No selected script on job — run after Gate 2')
  }

  const systemPrompt = loadAgentPrompt('template-architect', FALLBACK_SYSTEM)

  const format = job.format ?? 'carousel'
  const slides = selectedScript.slides.map(s => ({
    id: s.id,
    type: s.type,
    title: s.title,
    copy: s.copy,
  }))

  const userPrompt = `format: ${format}
slides: ${JSON.stringify(slides, null, 2)}`

  console.log(`[TemplateArchitect] Calling Claude for job ${job.id} (${format}, ${slides.length} slides)`)

  const raw = await callSonnet(systemPrompt, userPrompt)
  const spec = extractJSON<TemplateSpec>(raw)

  console.log(`[TemplateArchitect] deck_pattern=${spec.deck_pattern} slides=${spec.slide_count}`)

  return spec
}
