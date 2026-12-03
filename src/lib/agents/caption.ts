/**
 * Caption Agent — generates Instagram caption + hashtags + CTA using Claude Sonnet.
 */

import { Job } from '../schemas'
import { callSonnet, extractJSON } from '../claude'
import { writeJob, readProfile } from '../state'
import { writeJobFile, readJobFile } from '../workspace'
import { stripMarkup } from '../utils/markup'
import { loadAgentPrompt } from './load-agent-prompt'

type CaptionProfile = ReturnType<typeof readProfile>

/** The exact system + user prompt the Caption agent sends. Pure (reads only the agent prompt files). Also used by scripts/evals. */
export function buildCaptionPrompts(
  profile: CaptionProfile,
  topic: { title: string; evidence: string },
  slides: { type: string; title: string; copy: string }[],
): { system: string; user: string } {
  const brandName = profile.brandName || profile.name || 'your brand'
  const handle = (profile.instagramHandle || '').replace(/^@/, '')
  const tone = profile.tone || 'direct, confident, educational'
  const audience = profile.brandBrief?.audience || profile.audience || 'your target audience'

  const hardcodedPrompt = `You are the Caption Agent for an AI Instagram content engine.

Content brand: ${brandName}
Instagram handle: @${handle || 'yourbrand'}
Tone: ${tone}
Audience: ${audience}

CRITICAL: Never write "Pix60" anywhere. The content brand is ${brandName}.

Caption rules:
- First line MUST hook before the fold (no "I" start, no "Hey guys")
- 150-300 words total
- Reference the content brand (${brandName}) naturally
- End CTA must reference @${handle || 'yourbrand'}
- Natural line breaks for readability

Hashtag rules:
- 20-25 hashtags
- Mix: 5 broad (#AI, #business), 10 niche (#AItools, #nocode), 5-10 hyper-niche (#claudeai, #aiagents)
- No banned hashtags

Return ONLY valid JSON:
{
  "caption": "Full caption text with line breaks as \\n",
  "hashtags": ["hashtag1", "hashtag2", ...]
}`

  const appendContext = `Content brand: ${brandName}
Instagram handle: @${handle || 'yourbrand'}
Tone: ${tone}
Audience: ${audience}

CRITICAL: Never write "Pix60" anywhere. The content brand is ${brandName}.

Caption rules:
- First line MUST hook before the fold (no "I" start, no "Hey guys")
- 150-300 words total
- Reference the content brand (${brandName}) naturally
- End CTA must reference @${handle || 'yourbrand'}
- Natural line breaks for readability

Hashtag rules:
- 20-25 hashtags
- Mix: 5 broad (#AI, #business), 10 niche (#AItools, #nocode), 5-10 hyper-niche (#claudeai, #aiagents)
- No banned hashtags

Return ONLY valid JSON:
{
  "caption": "Full caption text with line breaks as \\n",
  "hashtags": ["hashtag1", "hashtag2", ...]
}`

  const SYSTEM_PROMPT = loadAgentPrompt('caption', hardcodedPrompt, appendContext)

  const slidesSummary = slides
    .map(s => `[${s.type.toUpperCase()}] ${s.title}: ${s.copy}`)
    .join('\n')

  const userPrompt = `Write an Instagram caption for this post:

Topic: ${topic.title}
Evidence: ${topic.evidence}

Content:
${slidesSummary}

Write the caption and 20-25 hashtags. Return JSON only.`

  return { system: SYSTEM_PROMPT, user: userPrompt }
}

export async function runCaption(job: Job): Promise<Partial<Job>> {
  console.log('[Caption] Starting caption agent')

  const profile = readProfile(job.userId)
  const selectedScript = job.scripts?.find(s => s.id === job.selectedScriptId)
  const topic = job.topics?.find(t => t.id === job.selectedTopicId)

  if (!selectedScript || !topic) {
    throw new Error('[Caption] No selected script or topic')
  }

  const { system: SYSTEM_PROMPT, user: userPrompt } = buildCaptionPrompts(profile, topic, selectedScript.slides)

  let caption = ''
  let hashtags: string[] = []

  try {
    const response = await callSonnet(SYSTEM_PROMPT, userPrompt)
    const parsed = extractJSON<{ caption: string; hashtags: string[] }>(response)
    caption = parsed.caption
    hashtags = parsed.hashtags.map(h => (h.startsWith('#') ? h : `#${h}`))
  } catch (err) {
    console.error('[Caption] Claude API failed, falling back to draft caption:', err)
    // Fall back to draft caption written by Content Agent
    const contentJson = readJobFile(job.id, 'content.json')
    const draftCaption = contentJson ? (JSON.parse(contentJson) as { caption?: string }).caption : null
    caption = draftCaption ?? `${topic.title}\n\n${selectedScript.slides[0]?.copy ?? ''}\n\nFollow for more.`
    hashtags = ['#AI', '#AItools', '#artificialintelligence', '#business', '#entrepreneur',
      '#nocode', '#automation', '#productivity', '#smallbusiness', '#startup',
      '#digitalmarketing', '#tech', '#innovation', '#futureofwork', '#aiautomation',
      '#aibusiness', '#chatgpt', '#machinelearning', '#workflow', '#growthhacking',
      '#contentmarketing', '#socialmediamarketing', '#marketingstrategy']
  }

  // Save caption.txt — strip *word* asterisks (not valid Instagram formatting)
  const captionText = `${stripMarkup(caption)}\n\n${hashtags.join(' ')}`
  writeJobFile(job.id, 'caption.txt', captionText)

  console.log('[Caption] Caption generated')

  const updatedJob: Partial<Job> = { caption, hashtags }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
