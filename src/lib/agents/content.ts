/**
 * Content Agent (05) — generates SEO carousel content for the selected topic.
 * Output: hook + per-slide copy (~20 words, saves/shares focused) + draft caption.
 * Downstream agents (Binder, Slide Design, Caption) receive output via job.scripts[0].
 */

import { Job, Script, Slide, BrandBrief } from '../schemas'
import { callSonnet, extractJSON } from '../claude'
import { writeJob, readProfile } from '../state'
import { writeJobFile } from '../workspace'
import { loadAgentPrompt, renderBrandBrief } from './load-agent-prompt'

function buildSystemPrompt(
  brandName: string, name: string, offer: string, brandBrief: BrandBrief | null | undefined,
  goal: string, topicsFavor: string, topicsAvoid: string,
): string {
  const avoid = topicsAvoid ? `\nAvoid in copy: ${topicsAvoid}` : ''
  return `You are the Content Agent for an AI Instagram carousel engine.

Content brand: ${brandName || name || 'your brand'}
Creator: ${name || ''}
Offer / niche: ${offer || 'AI tools and automation'}
${renderBrandBrief(brandBrief)}
Goal: ${goal || 'saves & shares over vanity metrics'}${avoid}

CRITICAL: Never reference "Pix60" in any slide, title, copy, or caption. Pix60 is the internal platform — the content brand is ${brandName || name || 'your brand'}.

Your job: Write one Instagram carousel content package optimized for saves and shares.

Slide rules:
- HOOK slide: bold claim or question that stops the scroll. Title in CAPS. Copy ≤20 words.
- CONTENT slides (3-4): one sharp insight each. Title in CAPS. Copy ≤20 words. Written for saves — actionable, concrete, surprising.
- CTA slide: earn the follow/save. Title in CAPS. Copy ≤20 words.

SEO rules:
- Extract 3-5 keywords from the topic. Weave them naturally into copy.
- Every slide must work standalone — no "as mentioned" or cross-slide references.

Typography rule: wrap ONE word/phrase per title in *asterisks* for italic contrast.
Example: "SIX SLIDES, *one prompt.*" / "CHANGE IT BY *talking* TO IT."

Draft caption rules (saved to content.json, refined later by Caption Agent):
- 100-200 words. Direct, no fluff.
- First line is the hook (no "I" start, no "Hey guys").
- End with one CTA.

Return ONLY valid JSON:
{
  "keywords": ["keyword1", "keyword2", "keyword3"],
  "slides": [
    { "id": 1, "type": "hook", "title": "BOLD CLAIM, *italic.*", "copy": "Copy — 20 words max." },
    { "id": 2, "type": "content", "title": "INSIGHT *word*", "copy": "Copy — 20 words max." },
    { "id": 3, "type": "content", "title": "ANOTHER *point*", "copy": "Copy — 20 words max." },
    { "id": 4, "type": "content", "title": "THIRD *insight*", "copy": "Copy — 20 words max." },
    { "id": 5, "type": "cta", "title": "MORE WHERE THIS *came from.*", "copy": "CTA — 20 words max." }
  ],
  "caption": "Draft IG caption text here."
}`
}

type ContentProfile = ReturnType<typeof readProfile>

/** The exact system + user prompt the Content agent sends. Pure (reads only the agent prompt files). Also used by scripts/evals. */
export function buildContentPrompts(
  profile: ContentProfile,
  selectedTopic: { title: string; evidence: string },
  instruction?: string,
): { system: string; user: string } {
  const hardcodedPrompt = buildSystemPrompt(
    profile.brandName,
    profile.name,
    profile.offer || profile.niche,
    profile.brandBrief,
    profile.goal,
    profile.topicsFavor,
    profile.topicsAvoid,
  )

  const brandName = profile.brandName || profile.name || 'your brand'
  const avoid = profile.topicsAvoid ? `\nAvoid in copy: ${profile.topicsAvoid}` : ''
  const appendContext = `Content brand: ${brandName}
Creator: ${profile.name || ''}
Offer / niche: ${profile.offer || profile.niche || 'AI tools and automation'}
${renderBrandBrief(profile.brandBrief)}
Goal: ${profile.goal || 'saves & shares over vanity metrics'}${avoid}

CRITICAL: Never reference "Pix60" in any slide, title, copy, or caption. The content brand is ${brandName}.

Slide rules:
- HOOK slide: bold claim or question that stops the scroll. Title in CAPS. Copy ≤20 words.
- CONTENT slides (3-4): one sharp insight each. Title in CAPS. Copy ≤20 words. Written for saves — actionable, concrete, surprising.
- CTA slide: earn the follow/save. Title in CAPS. Copy ≤20 words.

SEO rules:
- Extract 3-5 keywords from the topic. Weave them naturally into copy.
- Every slide must work standalone — no "as mentioned" or cross-slide references.

Typography rule: wrap ONE word/phrase per title in *asterisks* for italic contrast.
Example: "SIX SLIDES, *one prompt.*" / "CHANGE IT BY *talking* TO IT."

Return ONLY valid JSON:
{
  "keywords": ["keyword1", "keyword2", "keyword3"],
  "slides": [
    { "id": 1, "type": "hook", "title": "BOLD CLAIM, *italic.*", "copy": "Copy — 20 words max." },
    { "id": 2, "type": "content", "title": "INSIGHT *word*", "copy": "Copy — 20 words max." },
    { "id": 3, "type": "content", "title": "ANOTHER *point*", "copy": "Copy — 20 words max." },
    { "id": 4, "type": "content", "title": "THIRD *insight*", "copy": "Copy — 20 words max." },
    { "id": 5, "type": "cta", "title": "MORE WHERE THIS *came from.*", "copy": "CTA — 20 words max." }
  ],
  "caption": "Draft IG caption text here."
}`

  const systemPrompt = loadAgentPrompt('content', hardcodedPrompt, appendContext)

  const userPrompt = `Write carousel content for this topic:

Topic: ${selectedTopic.title}
Evidence: ${selectedTopic.evidence}${instruction ? `\n\nUser instruction: ${instruction}` : ''}

Return 5-6 slides + keywords + draft caption as JSON.`

  return { system: systemPrompt, user: userPrompt }
}

export async function runContent(job: Job): Promise<Partial<Job>> {
  console.log('[Content] Starting content agent')

  const selectedTopic = job.topics?.find(t => t.id === job.selectedTopicId)
  if (!selectedTopic) throw new Error('[Content] No selected topic found')

  const profile = readProfile(job.userId)
  const { system, user } = buildContentPrompts(profile, selectedTopic, job.rerunInstructions?.['5'])

  const response = await callSonnet(system, user)
  const parsed = extractJSON<{ keywords: string[]; slides: Slide[]; caption: string }>(response)

  const slides: Slide[] = parsed.slides.map((s, i) => ({ ...s, id: i + 1 }))

  // Wrap as Script so Binder, SlideDesign, Caption all work unchanged
  const script: Script = {
    id: 1,
    topicId: selectedTopic.id,
    topicTitle: selectedTopic.title,
    slides,
    selected: true,
  }

  // Write content.json per /data spec
  writeJobFile(job.id, 'content.json', JSON.stringify({
    topic: selectedTopic.title,
    keywords: parsed.keywords ?? [],
    slides,
    caption: parsed.caption ?? '',
  }, null, 2))

  console.log(`[Content] Generated ${slides.length} slides for "${selectedTopic.title}"`)

  const updatedJob: Partial<Job> = {
    scripts: [script],
    selectedScriptId: 1,
  }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
