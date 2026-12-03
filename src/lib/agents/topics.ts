/**
 * Trending Topics Agent — ranks and validates top 3 topics from research data.
 * Uses Claude Haiku to score relevance, recency, audience fit, and evidence quality.
 */

import { Job, Topic } from '../schemas'
import { callHaiku, extractJSON } from '../claude'
import { writeJob, listJobs, readProfile } from '../state'
import { loadAgentPrompt, renderBrandBrief } from './load-agent-prompt'

function getRecentTopics(): string[] {
  try {
    const recent = listJobs().slice(0, 14)
    return recent.map(j => j.topic).filter((t): t is string => t !== null)
  } catch {
    return []
  }
}

export async function runTopics(job: Job): Promise<Partial<Job>> {
  console.log('[Topics] Starting topics agent')

  const profile = readProfile(job.userId)
  const goal = profile.goal || 'saves & shares over vanity metrics'
  const niche = profile.offer || profile.niche || 'AI tools and automation'
  const favorLine = profile.topicsFavor ? `\nFavor topics about: ${profile.topicsFavor}` : ''
  const avoidLine = profile.topicsAvoid ? `\nAvoid topics about: ${profile.topicsAvoid}` : ''

  const research = job.researchData ?? []
  const recentTopics = getRecentTopics()

  const hardcodedPrompt = `You are the Trending Topics Agent for an AI Instagram content engine.
Brand niche: ${niche}
${renderBrandBrief(profile.brandBrief)}
Content goal: ${goal}${favorLine}${avoidLine}

You receive raw research data and produce a ranked top-3 list of Instagram carousel topics.
Scoring criteria (0-100):
- Relevance to audience (30 pts): will this audience care?
- Recency & freshness (25 pts): is this truly new news or insight?
- Engagement signal (25 pts): do the source metrics suggest virality/saves?
- Brand fit (20 pts): educational carousel — not clickbait, not generic

Return ONLY valid JSON in this exact shape:
{
  "topics": [
    {
      "id": 1,
      "rank": 1,
      "title": "Carousel title (clear, punchy, Instagram-ready)",
      "score": 94,
      "evidence": "1-2 sentence evidence summary citing source + metric",
      "selected": false
    }
  ]
}`

  const appendContext = `Brand niche: ${niche}
${renderBrandBrief(profile.brandBrief)}
Content goal: ${goal}${favorLine}${avoidLine}

Scoring criteria (0-100):
- Relevance to audience (30 pts): will this audience care?
- Recency & freshness (25 pts): is this truly new news or insight?
- Engagement signal (25 pts): do the source metrics suggest virality/saves?
- Brand fit (20 pts): educational carousel — not clickbait, not generic

Return ONLY valid JSON in this exact shape:
{
  "topics": [
    {
      "id": 1,
      "rank": 1,
      "title": "Carousel title (clear, punchy, Instagram-ready)",
      "score": 94,
      "evidence": "1-2 sentence evidence summary citing source + metric",
      "selected": false
    }
  ]
}`

  const systemPrompt = loadAgentPrompt('topics', hardcodedPrompt, appendContext)

  const researchSummary = research
    .map((r, i) => `${i + 1}. [${r.sourceType.toUpperCase()}] ${r.claim}\n   Source: ${r.source} | Signal: ${r.engagementSignal}`)
    .join('\n\n')

  const userPrompt = `Here is today's research data:

${researchSummary}

Recent topics (last 14 days — avoid duplicates):
${recentTopics.length > 0 ? recentTopics.map(t => `- ${t}`).join('\n') : '(none)'}

Produce the top-3 ranked Instagram carousel topics. Score rigorously. Return JSON only.`

  const response = await callHaiku(systemPrompt, userPrompt)

  let topics: Topic[]
  try {
    const parsed = extractJSON<{ topics: Topic[] }>(response)
    topics = parsed.topics.slice(0, 3).map((t, i) => ({
      ...t,
      id: i + 1,
      rank: i + 1,
      selected: false,
    }))
  } catch (err) {
    console.error('[Topics] Failed to parse Claude response:', err)
    topics = []
  }

  // Never leave Gate 1 with nothing to pick — if Claude returned zero topics
  // (parse failure, or a legitimate but unusable empty list), build fallback
  // topics straight from the research items so the user always has options.
  if (topics.length === 0) {
    console.warn('[Topics] No topics produced — falling back to research-derived topics')
    topics = research.slice(0, 3).map((r, i) => ({
      id: i + 1,
      rank: i + 1,
      title: r.claim.slice(0, 80),
      score: 80 - i * 5,
      evidence: `${r.source}: ${r.engagementSignal}`,
      selected: false,
    }))
  }

  console.log(`[Topics] Generated ${topics.length} topics`)

  const updatedJob: Partial<Job> = { topics }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
