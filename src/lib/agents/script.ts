/**
 * Script Agent — writes carousel scripts for the top 3 topics using Claude Sonnet.
 * Format: Hook + 3-4 content slides + CTA. Non-selected scripts saved as drafts.
 */

import { Job, Script, Slide } from '../schemas'
import { callSonnet, extractJSON } from '../claude'
import { writeJob } from '../state'
import { writeJobFile } from '../workspace'

const SYSTEM_PROMPT = `You are the Script Agent for Pix60, an AI Instagram content engine.

Your audience: SMB owners, executives, no-code builders.
Your format: Instagram carousel scripts — 5-6 slides per carousel.

Slide structure:
1. HOOK — earns the swipe (pattern interrupt, bold claim, question, or stat)
2-4. CONTENT — one sharp insight per slide, no filler, always actionable
5 (or 6). CTA — earns the follow/save (clear single action)

Rules:
- Every word earns its place. No fluff, no filler.
- Hook must make them stop scrolling.
- Each content slide = one idea, stated simply.
- CTA must feel like a natural next step, not a demand.
- Monochrome brand: copy must work without color context.
- Typography: wrap ONE contrast word/phrase in *asterisks* per title for italic serif treatment. Examples: "SIX SLIDES, *one prompt.*" / "CHANGE IT BY *talking* TO IT." / "MORE WHERE THIS *came from.*"

Return ONLY valid JSON in this exact shape:
{
  "slides": [
    { "id": 1, "type": "hook", "title": "BOLD CLAIM, *italic contrast.*", "copy": "Slide body copy (1-3 sentences max)" },
    { "id": 2, "type": "content", "title": "INSIGHT *word*", "copy": "Insight copy." },
    { "id": 3, "type": "content", "title": "ANOTHER *point*", "copy": "Insight copy." },
    { "id": 4, "type": "content", "title": "THIRD *insight*", "copy": "Insight copy." },
    { "id": 5, "type": "cta", "title": "MORE WHERE THIS *came from.*", "copy": "CTA copy." }
  ]
}`

async function writeScriptForTopic(topicTitle: string, topicEvidence: string): Promise<Slide[]> {
  const userPrompt = `Write a carousel script for this topic:

Topic: ${topicTitle}
Evidence/context: ${topicEvidence}

Return 5-6 slides in JSON format. Hook must earn the swipe. Each content slide = one sharp insight. CTA = one clear action.`

  const response = await callSonnet(SYSTEM_PROMPT, userPrompt)

  const parsed = extractJSON<{ slides: Slide[] }>(response)
  return parsed.slides.map((s, i) => ({ ...s, id: i + 1 }))
}

export async function runScript(job: Job): Promise<Partial<Job>> {
  console.log('[Script] Starting script agent')

  const topics = job.topics ?? []
  const scripts: Script[] = []

  for (let i = 0; i < Math.min(topics.length, 3); i++) {
    const topic = topics[i]
    console.log(`[Script] Writing script ${i + 1}/3 for: ${topic.title}`)

    try {
      const slides = await writeScriptForTopic(topic.title, topic.evidence)
      const script: Script = {
        id: i + 1,
        topicId: topic.id,
        topicTitle: topic.title,
        slides,
        selected: false,
      }
      scripts.push(script)

      // Save draft to disk
      const isDraft = topic.id !== job.selectedTopicId
      const filename = isDraft ? `script_topic_${topic.id}_draft.json` : `script_topic_${topic.id}.json`
      writeJobFile(job.id, filename, JSON.stringify(script, null, 2))
    } catch (err) {
      console.error(`[Script] Failed for topic ${topic.id}:`, err)
    }
  }

  console.log(`[Script] Generated ${scripts.length} scripts`)

  const updatedJob: Partial<Job> = { scripts }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
