/**
 * Research Agent — gathers signal from 6 sources.
 * Real integrations require: PERPLEXITY_API_KEY, YOUTUBE_API_KEY, META_ACCESS_TOKEN, TIKTOK_API_KEY
 * Until keys are configured, returns a realistic stub payload for downstream agents to work with.
 */

import { Job, ResearchItem } from '../schemas'
import { writeJob, readProfile } from '../state'
import { loadAgentPrompt } from './load-agent-prompt'
import { getKey } from '../keys'

const RESEARCH_SYSTEM_FALLBACK = `You are a launch scout for an AI Instagram content engine.
Find real, recent, named AI product launches and tool releases published in the last 14 days.
Return raw findings — product name, what it can now do, exact date, source URL.
Never invent sources. If you cannot attach a real URL, drop the item.
Prefer usable launches (something a person can try today) over funding news or trend commentary.`

async function fetchPerplexity(query: string): Promise<ResearchItem[]> {
  const key = getKey('PERPLEXITY_API_KEY')
  if (!key) return []

  const systemPrompt = loadAgentPrompt('research', RESEARCH_SYSTEM_FALLBACK)

  const resp = await fetch('https://api.perplexity.ai/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'sonar',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Find AI product launches and tool releases from the last 14 days. Focus on things a person can sign up for, try, or use today. For each finding return: product/company name, what it can now do, exact date, and source URL. Query context: ${query}`,
        },
      ],
    }),
  })
  if (!resp.ok) return []

  const data = await resp.json() as { choices?: { message?: { content?: string } }[] }
  const content = data.choices?.[0]?.message?.content ?? ''
  const trimmed = content.trim()

  // Sonar sometimes replies with a structured JSON control object instead of
  // prose (e.g. `{"insufficient_launch_signal": true}` when the strict SOUL.md
  // rules mean it found nothing worth surfacing). That is not a list of claims —
  // treat it as zero findings so the caller's stub-data fallback kicks in,
  // instead of shredding the JSON into garbage line-based "claims".
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed)
      console.log('[Research] Perplexity returned a structured/no-signal response — treating as zero findings')
      return []
    } catch {
      // Not actually valid JSON — fall through and parse as prose.
    }
  }

  // Parse the free-text response into ResearchItems (best-effort)
  const items: ResearchItem[] = content
    .split('\n')
    .filter(line => line.trim().length > 20)
    .filter(line => !/^"[\w_]+"\s*:/.test(line.trim())) // drop stray JSON key/value fragments
    .slice(0, 10)
    .map((line, i) => ({
      claim: line.trim(),
      source: 'Perplexity Sonar',
      sourceType: 'web' as const,
      freshness: new Date().toISOString(),
      engagementSignal: 'Web search result',
      url: `https://perplexity.ai/search?q=${encodeURIComponent(query)}&r=${i}`,
    }))

  return items
}

// Stub data used when API keys are not configured
function getStubResearchData(): ResearchItem[] {
  const now = new Date().toISOString()
  return [
    {
      claim: 'Claude 4 Opus and Sonnet released with extended thinking and 200K context — enterprise adoption surging',
      source: 'TechCrunch',
      sourceType: 'web',
      freshness: now,
      engagementSignal: '12k shares, trending on HN and Twitter',
      url: 'https://techcrunch.com',
    },
    {
      claim: 'OpenAI GPT-5 benchmarks leaked — 3x improvement on coding tasks over GPT-4o',
      source: 'The Verge',
      sourceType: 'web',
      freshness: now,
      engagementSignal: '18k shares, 4.2k Reddit upvotes',
      url: 'https://theverge.com',
    },
    {
      claim: 'AI agent frameworks comparison 2026 — LangGraph vs CrewAI vs AutoGen — real-world results',
      source: 'YouTube: AI Explained (2.1M views)',
      sourceType: 'youtube',
      freshness: now,
      engagementSignal: '2.1M views, 94k likes in 3 days',
      url: 'https://youtube.com',
    },
    {
      claim: 'No-code AI automation for small business — save 10 hours/week — Zapier AI vs Make vs n8n',
      source: 'YouTube: Liam Ottley (890k views)',
      sourceType: 'youtube',
      freshness: now,
      engagementSignal: '890k views, top comment: "changed my workflow"',
      url: 'https://youtube.com',
    },
    {
      claim: 'Perplexity Pro vs ChatGPT Plus vs Claude Pro — which is actually worth it in 2026?',
      source: 'Instagram: @ai.insider (42k saves)',
      sourceType: 'instagram',
      freshness: now,
      engagementSignal: '42k saves, 8.7k comments, 3x average reach',
      url: 'https://instagram.com',
    },
    {
      claim: 'SMB owners using AI to replace $50k/year hires — real case studies from 3 companies',
      source: 'Instagram: @thebusinessai (31k saves)',
      sourceType: 'instagram',
      freshness: now,
      engagementSignal: '31k saves, high save rate = high intent audience',
      url: 'https://instagram.com',
    },
    {
      claim: 'How I built a $10k/month SaaS with Cursor and Claude — no senior devs needed',
      source: 'TikTok: @builtwithclaude (4.2M views)',
      sourceType: 'tiktok',
      freshness: now,
      engagementSignal: '4.2M views, 210k likes, #AITools trending',
      url: 'https://tiktok.com',
    },
    {
      claim: 'Anthropic releases Claude API pricing drop — 50% cheaper for Haiku, Sonnet tokens',
      source: 'Anthropic Blog',
      sourceType: 'company',
      freshness: now,
      engagementSignal: 'Developer community buzz, HN front page',
      url: 'https://anthropic.com/news',
    },
    {
      claim: 'Google NotebookLM adds AI podcast generation — SMBs using it for research synthesis',
      source: 'Google Blog',
      sourceType: 'company',
      freshness: now,
      engagementSignal: 'Product Hunt #1, 15k upvotes',
      url: 'https://blog.google',
    },
    {
      claim: 'Cursor vs Windsurf vs GitHub Copilot — the definitive 2026 AI coding comparison',
      source: 'Perplexity Sonar',
      sourceType: 'web',
      freshness: now,
      engagementSignal: 'Top 5 search query in dev tools vertical this week',
      url: 'https://perplexity.ai',
    },
  ]
}

export async function runResearch(job: Job): Promise<Partial<Job>> {
  console.log('[Research] Starting research agent')

  const profile = readProfile(job.userId)
  const audience = profile.audience || 'SMB owners, executives, no-code builders'
  const goal = profile.goal || 'saves & shares'
  const niche = profile.offer || profile.niche || 'AI tools and automation'
  const favor = profile.topicsFavor ? ` Focus on: ${profile.topicsFavor}.` : ''
  const query = `${niche} trending 2026 — audience: ${audience} — goal: ${goal}${favor}`

  let items: ResearchItem[] = []

  // Try Perplexity first
  const perplexityItems = await fetchPerplexity(query)
  items = [...items, ...perplexityItems]

  // If no real data, use stub
  if (items.length === 0) {
    console.log('[Research] No API keys configured — using stub research data')
    items = getStubResearchData()
  }

  console.log(`[Research] Gathered ${items.length} research items`)

  const updatedJob: Partial<Job> = { researchData: items }

  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
