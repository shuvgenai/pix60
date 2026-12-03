/**
 * Shared helper — loads SOUL.md + AGENTS.md for an agent at runtime.
 * Falls back to the provided hardcoded prompt if both files are missing or empty.
 * When files are present, `appendContext` (profile data + JSON format rules)
 * is appended after the loaded content so the agent still receives dynamic brand values.
 */

import { readAgentFile } from '../workspace'
import { BrandBrief } from '../schemas'

export function loadAgentPrompt(
  agentId: string,
  fallback: string,
  appendContext?: string,
): string {
  const soul = readAgentFile(agentId, 'SOUL.md').trim()
  const agents = readAgentFile(agentId, 'AGENTS.md').trim()

  if (!soul && !agents) return fallback

  const parts: string[] = []
  if (soul) parts.push(soul)
  if (agents) parts.push(agents)
  if (appendContext) parts.push(appendContext)

  return parts.join('\n\n---\n\n')
}

// ── Brand brief rendering ──────────────────────────────────────────────────
// Renders a tenant's structured BrandBrief into prompt text, layered on top of
// the structural SOUL.md/AGENTS.md content above via each agent's appendContext.
// Falls back to a generic, vertical-neutral default when a tenant has no brief yet.

const DEFAULT_BRAND_BRIEF: BrandBrief = {
  audience: 'your target audience',
  verticals: [],
  voiceDescriptors: 'direct, confident, educational',
  voiceSlogan: null,
  topicFramingMode: 'mixed',
  contentBenchmark: null,
  protagonistRoster: [],
  defaultProtagonist: null,
  bannedFramings: null,
}

export function renderBrandBrief(brief: BrandBrief | null | undefined): string {
  const b = brief ?? DEFAULT_BRAND_BRIEF
  const parts: string[] = [`Audience: ${b.audience || DEFAULT_BRAND_BRIEF.audience}`]

  if (b.verticals.length) parts.push(`Verticals: ${b.verticals.join(', ')}`)
  parts.push(`Voice: ${b.voiceDescriptors || DEFAULT_BRAND_BRIEF.voiceDescriptors}`)
  if (b.voiceSlogan) parts.push(`Slogan: "${b.voiceSlogan}"`)

  if (b.topicFramingMode === 'news_peg') {
    parts.push('Topic framing: NEWS PEG — headline states what a named thing can now do, tied to a real recent launch.')
  } else if (b.topicFramingMode === 'roundup') {
    parts.push('Topic framing: ROUNDUP — a numbered set of real, currently-usable items with a freshness signal.')
  } else if (b.topicFramingMode === 'news_peg_or_roundup') {
    parts.push(`Topic framing — every topic fits ONE of two formats:
FORMAT A — NEWS PEG: one specific launch. Shape: "[Product] just [verb] [object]."
FORMAT B — ROUNDUP: a numbered set of real, currently-usable items with a freshness signal. Shape: "6 launches you missed this week."
FRAMING — CAPABILITY, NOT COMMENTARY: the headline states what the named thing can NOW DO, using a concrete action verb. Ban commentary headlines ("what it means for…", "…cost breakdown", "…vs your stack", "how X is rising", "why you should care").
HARD GATES: NAMED (a real product/tool/company/number — no bare "AI", "automation", "systems"); CAPABILITY (headline describes an action the thing can now do).`)
  } else if (b.topicFramingMode === 'evergreen') {
    parts.push('Topic framing: EVERGREEN — timeless insight, no news-cycle dependency required.')
  }
  // 'mixed' → no constraint, agent picks per topic

  if (b.bannedFramings?.length) parts.push(`Avoid these framings: ${b.bannedFramings.join('; ')}`)
  if (b.contentBenchmark) parts.push(`Style north star: like ${b.contentBenchmark}.`)

  if (b.protagonistRoster.length) {
    const roster = b.protagonistRoster.map(p => `- ${p.name} — ${p.role}, ${p.tier}`).join('\n')
    parts.push(`Protagonist roster — use ONLY these, never invent names:\n${roster}`)
    if (b.defaultProtagonist) parts.push(`Default protagonist when unsure: ${b.defaultProtagonist}`)
  }

  return parts.join('\n')
}
