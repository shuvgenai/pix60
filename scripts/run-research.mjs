/**
 * One-shot Research agent runner.
 * Mirrors runResearch() in src/lib/agents/research.ts — pure JS, no build step.
 *
 * Usage:
 *   node scripts/run-research.mjs
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')

// ── Load .env.local so PERPLEXITY_API_KEY is available ──────────────────────
function loadEnv() {
  const envFile = path.join(ROOT, '.env.local')
  if (!fs.existsSync(envFile)) return
  for (const line of fs.readFileSync(envFile, 'utf-8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
    if (!process.env[key]) process.env[key] = val
  }
}
loadEnv()

// ── Read profile.json ────────────────────────────────────────────────────────
function readProfile() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/profile/profile.json'), 'utf-8'))
  } catch {
    return {}
  }
}

// ── Read agent SOUL.md / AGENTS.md (mirrors loadAgentPrompt) ────────────────
function readAgentFile(agentId, filename) {
  const p = path.join(ROOT, 'data/agents', agentId, filename)
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf-8').trim()
  const g = path.join(ROOT, 'data/agents/_global', filename)
  if (fs.existsSync(g)) return fs.readFileSync(g, 'utf-8').trim()
  return ''
}

function loadAgentPrompt(agentId, fallback) {
  const soul = readAgentFile(agentId, 'SOUL.md')
  const agents = readAgentFile(agentId, 'AGENTS.md')
  if (!soul && !agents) return fallback
  return [soul, agents].filter(Boolean).join('\n\n---\n\n')
}

// ── Stub data (used when no PERPLEXITY_API_KEY) ──────────────────────────────
function getStubData() {
  const now = new Date().toISOString()
  return [
    { claim: 'Claude 4 Opus and Sonnet released with extended thinking and 200K context', source: 'TechCrunch', sourceType: 'web', freshness: now, engagementSignal: '12k shares', url: 'https://techcrunch.com' },
    { claim: 'OpenAI GPT-5 benchmarks leaked — 3x improvement on coding tasks over GPT-4o', source: 'The Verge', sourceType: 'web', freshness: now, engagementSignal: '18k shares', url: 'https://theverge.com' },
    { claim: 'AI agent frameworks comparison 2026 — LangGraph vs CrewAI vs AutoGen', source: 'YouTube: AI Explained (2.1M views)', sourceType: 'youtube', freshness: now, engagementSignal: '2.1M views in 3 days', url: 'https://youtube.com' },
    { claim: 'No-code AI automation for small business — save 10 hours/week', source: 'YouTube: Liam Ottley (890k views)', sourceType: 'youtube', freshness: now, engagementSignal: '890k views', url: 'https://youtube.com' },
    { claim: 'Perplexity Pro vs ChatGPT Plus vs Claude Pro — which is worth it in 2026?', source: 'Instagram: @ai.insider (42k saves)', sourceType: 'instagram', freshness: now, engagementSignal: '42k saves', url: 'https://instagram.com' },
    { claim: 'SMB owners using AI to replace $50k/year hires — real case studies', source: 'Instagram: @thebusinessai (31k saves)', sourceType: 'instagram', freshness: now, engagementSignal: '31k saves', url: 'https://instagram.com' },
    { claim: 'How I built a $10k/month SaaS with Cursor and Claude — no senior devs', source: 'TikTok: @builtwithclaude (4.2M views)', sourceType: 'tiktok', freshness: now, engagementSignal: '4.2M views', url: 'https://tiktok.com' },
    { claim: 'Anthropic releases Claude API pricing drop — 50% cheaper for Haiku, Sonnet', source: 'Anthropic Blog', sourceType: 'company', freshness: now, engagementSignal: 'HN front page', url: 'https://anthropic.com/news' },
  ]
}

// ── Call Perplexity ──────────────────────────────────────────────────────────
async function fetchPerplexity(query, systemPrompt) {
  const key = process.env.PERPLEXITY_API_KEY
  if (!key) return null

  console.log('\n[Research] Calling Perplexity Sonar…')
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

  if (!resp.ok) {
    console.error(`[Research] Perplexity returned ${resp.status}`)
    return null
  }

  const data = await resp.json()
  const content = data.choices?.[0]?.message?.content ?? ''
  return content
    .split('\n')
    .filter(line => line.trim().length > 20)
    .slice(0, 10)
    .map((line, i) => ({
      claim: line.trim(),
      source: 'Perplexity Sonar',
      sourceType: 'web',
      freshness: new Date().toISOString(),
      engagementSignal: 'Web search result',
      url: `https://perplexity.ai/search?q=${encodeURIComponent(query)}&r=${i}`,
    }))
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  const profile = readProfile()
  const audience = profile.audience || 'SMB owners, executives, no-code builders'
  const goal     = profile.goal    || 'saves & shares'
  const niche    = profile.offer   || profile.niche || 'AI tools and automation'
  const favor    = profile.topicsFavor ? ` Focus on: ${profile.topicsFavor}.` : ''
  const query    = `${niche} trending 2026 — audience: ${audience} — goal: ${goal}${favor}`

  const FALLBACK_SYSTEM = `You are a launch scout for an AI Instagram content engine.
Find real, recent, named AI product launches and tool releases published in the last 14 days.
Return raw findings — product name, what it can now do, exact date, source URL.
Never invent sources. If you cannot attach a real URL, drop the item.
Prefer usable launches (something a person can try today) over funding news or trend commentary.`

  const systemPrompt = loadAgentPrompt('research', FALLBACK_SYSTEM)

  let items = await fetchPerplexity(query, systemPrompt)

  if (!items || items.length === 0) {
    console.log('[Research] No Perplexity key or empty response — using stub data')
    items = getStubData()
  }

  console.log(`\n[Research] ── ${items.length} findings ──────────────────────────\n`)
  items.forEach((item, i) => {
    console.log(`${i + 1}. [${item.sourceType.toUpperCase()}] ${item.claim}`)
    console.log(`   Source: ${item.source}`)
    console.log(`   Signal: ${item.engagementSignal}`)
    console.log(`   URL:    ${item.url}`)
    console.log(`   Fresh:  ${item.freshness}\n`)
  })

  console.log('[Research] Done.')
}

main().catch(err => { console.error(err); process.exit(1) })
