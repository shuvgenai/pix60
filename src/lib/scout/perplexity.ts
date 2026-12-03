import { ScoutResult } from './types'
import { loadAgentPrompt } from '../agents/load-agent-prompt'
import { getKey } from '../keys'

const RESEARCH_SYSTEM_FALLBACK = `You are a launch scout for an AI Instagram content engine.
Find real, recent, named AI product launches and tool releases published in the last 14 days.
Return raw findings — product name, what it can now do, exact date, source URL.
Never invent sources. If you cannot attach a real URL, drop the item.
Prefer usable launches (something a person can try today) over funding news or trend commentary.`

// Never throws — missing config, network error, or non-2xx all resolve to [].
export async function searchPerplexity(topicLabel: string, sourceUrl?: string | null): Promise<ScoutResult[]> {
  const key = getKey('PERPLEXITY_API_KEY')
  if (!key) return []
  try {
    const systemPrompt = loadAgentPrompt('research', RESEARCH_SYSTEM_FALLBACK)
    const userMessage = sourceUrl
      ? `Research this topic for an Instagram carousel: "${topicLabel}". Primary source URL to analyse: ${sourceUrl}. Return: what this is about, why it matters to SMB owners or AI practitioners, key stats or evidence, and a freshness signal (date/recency). Be concise — 2–3 sentences of evidence.`
      : `Research this topic for an Instagram carousel: "${topicLabel}". Return: what this is about, why it matters to SMB owners or AI practitioners, key stats or evidence, and a freshness signal. Be concise — 2–3 sentences of evidence.`

    const res = await fetch('https://api.perplexity.ai/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'sonar',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
      }),
    })
    if (!res.ok) return []

    const data = await res.json() as { choices?: { message?: { content?: string } }[] }
    const evidence = (data.choices?.[0]?.message?.content ?? '').trim()
    if (!evidence) return []

    return [{
      source: 'perplexity',
      title: topicLabel,
      snippet: evidence,
      url: sourceUrl ?? `https://perplexity.ai/search?q=${encodeURIComponent(topicLabel)}`,
      publishedAt: new Date().toISOString(),
    }]
  } catch {
    return []
  }
}
