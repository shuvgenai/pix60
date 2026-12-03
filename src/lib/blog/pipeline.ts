/**
 * Blog pipeline, stage 1: Research -> Topic rating -> (user approves a topic).
 * Standalone from the 10-stage carousel orchestrator on purpose — that one is
 * built around slide stages; the blog keeps its own state in `blog_posts`.
 *
 * Phase 3 continues from status 'topic_approved' (Outline -> Writer -> SEO -> QA).
 */
import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { blogPosts, users } from '../db/schema'
import { postUrl } from './public'
import { readProfile } from '../state'
import { generateCover } from './cover'
import { getKey } from '../keys'
import { callHaiku, callSonnet } from '../claude'
import { loadSkills } from './skills'
import { runChecks, type PostReport } from './checks'
import { normalizeSlug, postSlugFromTitle } from './slug'

// ── types ───────────────────────────────────────────────────────────────────

export interface BlogResearch {
  live: boolean // false = no Perplexity key / call failed -> no real sources
  summary: string
  facts: { claim: string; source: string; url: string }[]
  relatedQuestions: string[]
  serpNotes: string
  topicIdeas: { title: string; why: string }[]
  sources: { title: string; url: string }[]
}

export const BREAKDOWN_MAX = { demand: 25, gap: 20, intent: 15, brand: 20, fresh: 10, sources: 10 } as const
type BreakdownKey = keyof typeof BREAKDOWN_MAX

export interface TopicCandidate {
  title: string
  keyword: string
  intent: 'informational' | 'commercial' | 'transactional' | 'navigational'
  angle: string
  breakdown: Record<BreakdownKey, number>
  reasons: Partial<Record<BreakdownKey, string>>
  risks: string[]
  score: number // computed in code from breakdown — never trusted from the model
  verdict: 'strong' | 'improve' | 'weak'
  isUserTopic: boolean
}

export function verdictFor(score: number): TopicCandidate['verdict'] {
  return score >= 80 ? 'strong' : score >= 60 ? 'improve' : 'weak'
}

// ── helpers ─────────────────────────────────────────────────────────────────

function parseJsonLoose<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const body = fenced ? fenced[1] : text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end <= start) throw new Error('No JSON object in model response')
  return JSON.parse(body.slice(start, end + 1)) as T
}

const str = (v: unknown, max = 400): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const strArr = (v: unknown, n: number, max = 200): string[] =>
  Array.isArray(v) ? v.map(x => str(x, max)).filter(Boolean).slice(0, n) : []

function emptyResearch(): BlogResearch {
  return { live: false, summary: '', facts: [], relatedQuestions: [], serpNotes: '', topicIdeas: [], sources: [] }
}

// ── research ────────────────────────────────────────────────────────────────

async function researchTopic(
  topic: string | null,
  profile: ReturnType<typeof readProfile>,
): Promise<BlogResearch> {
  const key = getKey('PERPLEXITY_API_KEY')
  if (!key) return emptyResearch()

  const niche = profile.offer || profile.niche || 'general business'
  const audience = profile.audience || 'general readers'
  const favor = profile.topicsFavor ? ` Prefer: ${profile.topicsFavor}.` : ''
  const avoid = profile.topicsAvoid ? ` Avoid: ${profile.topicsAvoid}.` : ''

  const task = topic
    ? `Research this blog topic for an SEO article: "${topic}". Audience: ${audience}.`
    : `Find 5 timely blog topics people are actively searching for in: ${niche}. Audience: ${audience}.${favor}${avoid}`

  const system =
    'You are an SEO research assistant. Use only real, current web sources. Never invent facts, statistics or URLs. ' +
    'Reply with ONLY a JSON object: {"summary": string, "facts": [{"claim": string, "source": string, "url": string}], ' +
    '"relatedQuestions": [string], "serpNotes": string (what the top-ranking pages cover and what they miss), ' +
    '"topicIdeas": [{"title": string, "why": string}] (only when asked to find topics, else [])}. ' +
    'Each fact must have a real source name and URL. Max 8 facts, 6 related questions.'

  try {
    const resp = await fetch('https://api.perplexity.ai/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'sonar',
        messages: [{ role: 'system', content: system }, { role: 'user', content: task }],
      }),
      signal: AbortSignal.timeout(90_000),
    })
    if (!resp.ok) {
      console.warn(`[Blog] Perplexity HTTP ${resp.status} — continuing without live research`)
      return emptyResearch()
    }
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[]
      citations?: string[]
    }
    const content = data.choices?.[0]?.message?.content ?? ''
    const citations = Array.isArray(data.citations) ? data.citations.filter(c => typeof c === 'string') : []

    let parsed: Record<string, unknown>
    try {
      parsed = parseJsonLoose<Record<string, unknown>>(content)
    } catch {
      // Prose answer instead of JSON: keep it as the summary, sources from citations.
      return { ...emptyResearch(), live: true, summary: content.slice(0, 1500), sources: citations.slice(0, 8).map(u => ({ title: u, url: u })) }
    }

    const facts = (Array.isArray(parsed.facts) ? (parsed.facts as Record<string, unknown>[]) : [])
      .map(f => ({ claim: str(f?.claim), source: str(f?.source, 100), url: str(f?.url, 500) }))
      .filter(f => f.claim && /^https?:\/\//.test(f.url)) // drop facts without a real URL
      .slice(0, 8)
    const ideas = (Array.isArray(parsed.topicIdeas) ? (parsed.topicIdeas as Record<string, unknown>[]) : [])
      .map(i => ({ title: str(i?.title, 160), why: str(i?.why) }))
      .filter(i => i.title)
      .slice(0, 6)

    const sourceMap = new Map<string, { title: string; url: string }>()
    for (const f of facts) sourceMap.set(f.url, { title: f.source || f.url, url: f.url })
    for (const c of citations.slice(0, 10)) if (!sourceMap.has(c)) sourceMap.set(c, { title: c, url: c })

    return {
      live: true,
      summary: str(parsed.summary, 1500),
      facts,
      relatedQuestions: strArr(parsed.relatedQuestions, 6),
      serpNotes: str(parsed.serpNotes, 800),
      topicIdeas: ideas,
      sources: [...sourceMap.values()].slice(0, 10),
    }
  } catch (err) {
    console.warn('[Blog] research failed — continuing without live research:', err instanceof Error ? err.message : err)
    return emptyResearch()
  }
}

// ── rating ──────────────────────────────────────────────────────────────────

async function rateTopics(
  userId: string,
  typedTopic: string | null,
  research: BlogResearch,
  notes: string | null,
): Promise<TopicCandidate[]> {
  const profile = readProfile(userId)

  const system = `${loadSkills('topic-rater', userId)}

---
You rate blog topics for this brand:
- Brand: ${profile.brandName || profile.name || 'the brand'}
- Offer: ${profile.offer || 'n/a'}
- Audience: ${profile.audience || 'n/a'}
- Tone: ${profile.tone || 'n/a'}
- Favor topics: ${profile.topicsFavor || 'none'}
- Avoid topics: ${profile.topicsAvoid || 'none'}

Return ONLY a JSON object:
{"candidates":[{"title":string,"keyword":string,"intent":"informational|commercial|transactional|navigational","angle":string,
"breakdown":{"demand":0-25,"gap":0-20,"intent":0-15,"brand":0-20,"fresh":0-10,"sources":0-10},
"reasons":{"demand":string,"gap":string,"intent":string,"brand":string,"fresh":string,"sources":string},
"risks":[string]}]}
Rules: score honestly, never inflate. Search volume is an estimate — say so in the demand reason.
${research.live ? '' : 'NO live research is available: "sources" must be 4 or lower and say that sources are missing.\n'}${
    typedTopic
      ? `Return exactly 3 candidates. Candidate 1 MUST be the user's topic with the title EXACTLY as typed. Candidates 2 and 3 are sharper or narrower alternatives (different angle or keyword) with their own honest scores.`
      : `Return exactly 3 candidates, chosen from the research topic ideas (or your own if none), best first.`
  }`

  const user = JSON.stringify({
    userTopic: typedTopic,
    userNotes: notes,
    research: {
      summary: research.summary,
      facts: research.facts,
      relatedQuestions: research.relatedQuestions,
      serpNotes: research.serpNotes,
      topicIdeas: research.topicIdeas,
    },
  })

  const raw = await callHaiku(system, user, 4096)
  const parsed = parseJsonLoose<{ candidates?: unknown }>(raw)
  const list = Array.isArray(parsed.candidates) ? (parsed.candidates as Record<string, unknown>[]) : []
  if (list.length === 0) throw new Error('Topic rater returned no candidates')

  const intents = ['informational', 'commercial', 'transactional', 'navigational'] as const

  return list.slice(0, 3).map((c, i): TopicCandidate => {
    const bd = (c.breakdown ?? {}) as Record<string, unknown>
    const reasons = (c.reasons ?? {}) as Record<string, unknown>
    const breakdown = {} as Record<BreakdownKey, number>
    const reasonOut: Partial<Record<BreakdownKey, string>> = {}
    let score = 0
    for (const k of Object.keys(BREAKDOWN_MAX) as BreakdownKey[]) {
      const n = Number(bd[k])
      const v = Number.isFinite(n) ? Math.max(0, Math.min(BREAKDOWN_MAX[k], Math.round(n))) : 0
      breakdown[k] = v
      score += v
      const r = str(reasons[k], 300)
      if (r) reasonOut[k] = r
    }
    const intent = intents.find(x => x === c.intent) ?? 'informational'
    const isUserTopic = !!typedTopic && i === 0
    return {
      // The user's own topic keeps their exact words, whatever the model returned.
      title: isUserTopic ? typedTopic! : str(c.title, 160),
      keyword: str(c.keyword, 80),
      intent,
      angle: str(c.angle, 300),
      breakdown,
      reasons: reasonOut,
      risks: strArr(c.risks, 4, 160),
      score,
      verdict: verdictFor(score),
      isUserTopic,
    }
  }).filter(c => c.title)
}

// ── pipeline stage runners ──────────────────────────────────────────────────

async function touch(id: string, patch: Partial<typeof blogPosts.$inferInsert>) {
  await db.update(blogPosts).set({ ...patch, updatedAt: new Date() }).where(eq(blogPosts.id, id))
}

async function runTopicStage(id: string, reuseResearch: boolean): Promise<void> {
  try {
    const [row] = await db.select().from(blogPosts).where(eq(blogPosts.id, id)).limit(1)
    if (!row) return

    let research = (reuseResearch ? (row.research as BlogResearch | null) : null) ?? null
    if (!research) {
      await touch(id, { status: 'researching', error: null })
      research = row.useResearch
        ? await researchTopic(row.topicInput, readProfile(row.userId))
        : emptyResearch()
      await touch(id, { research })
    }

    await touch(id, { status: 'rating' })
    const candidates = await rateTopics(row.userId, row.topicInput, research, row.notes)
    await touch(id, { candidates, status: 'awaiting_topic' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[Blog] topic stage failed:', message)
    await touch(id, { status: 'failed', error: message })
  }
}

// ── public API used by the routes ───────────────────────────────────────────

export async function createBlogPost(
  userId: string,
  input: { topic?: string; notes?: string; useResearch?: boolean },
): Promise<string> {
  const topic = input.topic?.trim() || null
  const [row] = await db
    .insert(blogPosts)
    .values({
      userId,
      status: 'researching',
      topicInput: topic,
      notes: input.notes?.trim() || null,
      useResearch: input.useResearch ?? true,
    })
    .returning({ id: blogPosts.id })
  void runTopicStage(row.id, false)
  return row.id
}

/** User edited their topic and wants it re-rated. Keeps the existing research. */
export async function rerateTopic(userId: string, id: string, topic: string): Promise<boolean> {
  const t = topic.trim()
  if (!t) return false
  const res = await db
    .update(blogPosts)
    .set({ topicInput: t, status: 'rating', candidates: null, selectedTopic: null, error: null, updatedAt: new Date() })
    .where(and(eq(blogPosts.id, id), eq(blogPosts.userId, userId)))
    .returning({ id: blogPosts.id })
  if (res.length === 0) return false
  void runTopicStage(id, true)
  return true
}

export type ApproveResult = { ok: true } | { ok: false; code: 'NOT_FOUND' | 'BAD_STATE' | 'BAD_INDEX' | 'WEAK_NEEDS_CONFIRM' }

/** Gate 1: user picks one rated candidate. Weak topics need an explicit confirm. */
export async function approveTopic(
  userId: string,
  id: string,
  index: number,
  writeAnyway: boolean,
): Promise<ApproveResult> {
  const post = await getPost(userId, id)
  if (!post) return { ok: false, code: 'NOT_FOUND' }
  if (post.status !== 'awaiting_topic') return { ok: false, code: 'BAD_STATE' }
  const candidates = (post.candidates ?? []) as TopicCandidate[]
  const chosen = candidates[index]
  if (!chosen) return { ok: false, code: 'BAD_INDEX' }
  if (chosen.verdict === 'weak' && !writeAnyway) return { ok: false, code: 'WEAK_NEEDS_CONFIRM' }

  await touch(id, { selectedTopic: chosen, keyword: chosen.keyword, status: 'outlining', error: null })
  void runWriteStage(id)
  return { ok: true }
}

/** Re-run Outline -> Writer -> checks for a post whose topic is already approved. */
export async function regeneratePost(userId: string, id: string): Promise<boolean> {
  const post = await getPost(userId, id)
  if (!post || !post.selectedTopic) return false
  if (!['awaiting_review', 'failed', 'ready'].includes(post.status)) return false
  await touch(id, { status: 'outlining', error: null })
  void runWriteStage(id)
  return true
}

// ── write stage: Outline -> Writer -> checks (-> one revision pass) ─────────

export interface OutlinePlan {
  titles: { title: string; formula: string }[]
  seoTitle: string
  metaDescription: string
  slug: string
  keyword: string
  secondaryKeywords: string[]
  intent: string
  targetWords: number
  sections: { h2: string; points: string[]; image: string | null }[]
  faq: string[]
  cta: string
  coverAlt: string
}

function brandBlock(userId: string): string {
  const p = readProfile(userId)
  return `Brand context (write as this brand, in its own voice; never mention the platform that runs this tool):
- Brand: ${p.brandName || p.name || 'the brand'}
- What it offers: ${p.offer || 'n/a'}
- Audience: ${p.audience || 'n/a'}
- Tone: ${p.tone || 'clear, practical, confident'}
- Goal of the content: ${p.goal || 'n/a'}
- Language: ${p.language || 'en'}`
}

async function buildOutline(
  userId: string,
  topic: TopicCandidate,
  research: BlogResearch,
  notes: string | null,
): Promise<OutlinePlan> {
  const system = `${loadSkills('outline', userId)}

---
${brandBlock(userId)}

You are the Outline agent. Plan one SEO blog post. Return ONLY a JSON object:
{"titles":[{"title":string,"formula":string}] (exactly 5, different formulas, each containing the keyword, 40-65 chars),
"seoTitle":string (50-60 chars),"metaDescription":string (140-160 chars, includes keyword),
"slug":string,"keyword":string,"secondaryKeywords":[string] (3-6),"intent":string,
"targetWords":number (700-2000, per the structure playbook),
"sections":[{"h2":string,"points":[string] (2-4 specific points to cover, grounded in the research),"image":string|null}] (4-7 sections, do not include the FAQ or Sources here),
"faq":[string] (3-5 real questions from the research related questions, or [] if none),
"cta":string (one sentence, from the brand's offer),
"coverAlt":string (alt text for a cover image)}`

  const user = JSON.stringify({
    approvedTopic: { title: topic.title, keyword: topic.keyword, intent: topic.intent, angle: topic.angle },
    userNotes: notes,
    research: {
      summary: research.summary,
      facts: research.facts,
      relatedQuestions: research.relatedQuestions,
      serpNotes: research.serpNotes,
    },
  })

  const raw = await callSonnet(system, user, 4096)
  const o = parseJsonLoose<Record<string, unknown>>(raw)

  const titles = (Array.isArray(o.titles) ? (o.titles as Record<string, unknown>[]) : [])
    .map(t => ({ title: str(t?.title, 140), formula: str(t?.formula, 60) }))
    .filter(t => t.title)
    .slice(0, 5)
  if (titles.length === 0) titles.push({ title: topic.title, formula: 'topic' })

  const sections = (Array.isArray(o.sections) ? (o.sections as Record<string, unknown>[]) : [])
    .map(s => ({ h2: str(s?.h2, 140), points: strArr(s?.points, 5, 240), image: str(s?.image, 160) || null }))
    .filter(s => s.h2)
    .slice(0, 8)
  if (sections.length < 3) throw new Error('Outline had fewer than 3 sections')

  const tw = Number(o.targetWords)
  return {
    titles,
    seoTitle: str(o.seoTitle, 80) || titles[0].title,
    metaDescription: str(o.metaDescription, 200),
    slug: str(o.slug, 100),
    keyword: topic.keyword || str(o.keyword, 80),
    secondaryKeywords: strArr(o.secondaryKeywords, 6, 60),
    intent: str(o.intent, 40) || topic.intent,
    targetWords: Number.isFinite(tw) ? Math.max(700, Math.min(2200, Math.round(tw))) : 1200,
    sections,
    faq: strArr(o.faq, 5, 200),
    cta: str(o.cta, 240),
    coverAlt: str(o.coverAlt, 200),
  }
}

function stripFences(text: string): string {
  const m = text.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/)
  return (m ? m[1] : text).trim()
}

/**
 * Safety net for writer output: drop code fences, and any leading front-matter the
 * model leaks despite instructions (Meta description / Slug / Title lines, a leading
 * H1, horizontal rules) so none of it shows up on the public page.
 */
function cleanBody(text: string): string {
  const lines = stripFences(text).split('\n')
  const meta = /^\s*[*_]*\s*(meta description|meta|slug|title|seo title|keyword|primary keyword|url|word count)\s*[*_]*\s*:/i
  let i = 0
  while (
    i < lines.length &&
    (lines[i].trim() === '' || meta.test(lines[i]) || /^\s*---+\s*$/.test(lines[i]) || /^#\s+/.test(lines[i]))
  ) i++
  return lines.slice(i).join('\n').trim()
}

async function writeDraft(
  userId: string,
  outline: OutlinePlan,
  title: string,
  research: BlogResearch,
  notes: string | null,
): Promise<string> {
  const system = `${loadSkills('writer', userId)}

---
${brandBlock(userId)}

You are the Writer agent. Write the full blog post body in Markdown.
Hard rules:
- Output ONLY the post body in Markdown. No title line, no meta description, no slug, no front matter, no preamble, no code fences, no commentary. The very first characters must be the intro paragraph.
- Do NOT write an H1. Start with the intro paragraph, then use "## " for each main section and "### " only for sub-points or FAQ questions.
- Follow the outline's sections in order, covering each point. Aim for about ${outline.targetWords} words.
- Use the primary keyword "${outline.keyword}" naturally in the first 100 words and in at least one H2. Weave in secondary keywords naturally.
- Use ONLY facts, numbers and URLs from the provided research. Cite with inline Markdown links [source name](url) using ONLY the provided URLs. If the research lacks a fact, do not invent one.
- Where an image would help, put [image: short description] on its own line.
${outline.faq.length ? '- End with a "## FAQ" section: each question as "### question" followed by a 40-60 word answer.\n' : ''}- Finish with one short call to action: ${outline.cta || 'use the brand offer'}
- Do not write a Sources section; it is added automatically.`

  const user = JSON.stringify({
    title,
    outline: { sections: outline.sections, faq: outline.faq, secondaryKeywords: outline.secondaryKeywords },
    userNotes: notes,
    research: {
      summary: research.summary,
      facts: research.facts,
      sources: research.sources,
      relatedQuestions: research.relatedQuestions,
    },
  })

  const raw = await callSonnet(system, user, 8000)
  const body = cleanBody(raw)
  if (body.length < 400) throw new Error('Writer returned an empty or too-short draft')
  return body
}

/** Sources section built in code from research sources the body actually links to. */
function withSourcesSection(body: string, research: BlogResearch): string {
  if (!research.live) return body
  const norm = (u: string) => u.replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase()
  const linked = new Set([...body.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(m => norm(m[1])))
  const used = research.sources.filter(s => linked.has(norm(s.url)))
  if (used.length === 0) return body
  const list = used.map(s => `- [${s.title}](${s.url})`).join('\n')
  return `${body.replace(/\n+## Sources[\s\S]*$/i, '')}\n\n## Sources\n\n${list}\n`
}

async function reviseDraft(
  userId: string,
  body: string,
  report: PostReport,
  research: BlogResearch,
): Promise<string> {
  const failed = report.checks.filter(c => !c.pass && c.id !== 'image-slots' && c.id !== 'cover-alt')
  const system = `${loadSkills('writer', userId)}

---
You are revising a blog post draft to fix specific quality-check failures. Return ONLY the full corrected Markdown body (no H1, no commentary, no code fences).
Keep the structure, meaning, links and [image: ...] lines. Fix only what the failed checks list. Never add facts, numbers or URLs that are not already in the draft or the provided research. Do not write a Sources section.`
  const user = JSON.stringify({
    failedChecks: failed.map(c => ({ check: c.label, detail: c.detail ?? null })),
    draft: body.replace(/\n+## Sources[\s\S]*$/i, ''),
    allowedUrls: research.sources.map(s => s.url),
  })
  return cleanBody(await callSonnet(system, user, 8000))
}

async function uniqueSlug(userId: string, id: string, base: string): Promise<string> {
  const rows = await db.select({ id: blogPosts.id, slug: blogPosts.slug }).from(blogPosts).where(eq(blogPosts.userId, userId))
  const taken = new Set(rows.filter(r => r.id !== id).map(r => r.slug).filter(Boolean) as string[])
  const root = base || 'post'
  if (!taken.has(root)) return root
  for (let n = 2; n < 100; n++) if (!taken.has(`${root}-${n}`)) return `${root}-${n}`
  return `${root}-${Date.now()}`
}

async function runWriteStage(id: string): Promise<void> {
  try {
    const [row] = await db.select().from(blogPosts).where(eq(blogPosts.id, id)).limit(1)
    if (!row || !row.selectedTopic) return
    const topic = row.selectedTopic as TopicCandidate
    const research = (row.research as BlogResearch | null) ?? emptyResearch()

    await touch(id, { status: 'outlining' })
    const outline = await buildOutline(row.userId, topic, research, row.notes)
    // Default title: the first option that contains the keyword (best for SEO), else the first.
    const kwLower = outline.keyword.toLowerCase()
    const bestIdx = Math.max(0, outline.titles.findIndex(t => kwLower && t.title.toLowerCase().includes(kwLower)))
    outline.titles = [outline.titles[bestIdx], ...outline.titles.filter((_, i) => i !== bestIdx)]
    const title = outline.titles[0].title
    const slug = await uniqueSlug(row.userId, id, postSlugFromTitle(outline.slug || title))
    await touch(id, { outline, title, slug, metaDescription: outline.metaDescription, keyword: outline.keyword, coverAlt: outline.coverAlt })

    await touch(id, { status: 'writing' })
    let body = withSourcesSection(await writeDraft(row.userId, outline, title, research, row.notes), research)

    await touch(id, { status: 'checking' })
    const input = {
      title, metaDescription: outline.metaDescription, slug, keyword: outline.keyword,
      coverAlt: outline.coverAlt, targetWords: outline.targetWords, research,
    }
    let report = runChecks({ ...input, bodyMd: body })

    // One automatic revision pass when the draft has real problems; keep it only if it is better.
    if (report.errors > 0 || report.warns >= 4) {
      try {
        const revised = withSourcesSection(await reviseDraft(row.userId, body, report, research), research)
        if (revised.length > 400) {
          const r2 = runChecks({ ...input, bodyMd: revised })
          if (r2.errors < report.errors || (r2.errors === report.errors && r2.warns < report.warns)) {
            body = revised
            report = r2
          }
        }
      } catch (err) {
        console.warn('[Blog] revision pass failed, keeping first draft:', err instanceof Error ? err.message : err)
      }
    }

    await touch(id, {
      bodyMd: body,
      sources: research.sources,
      seoReport: report,
      status: 'awaiting_review',
    })

    // Title image: fire-and-forget so a slow or failed image never delays or breaks the draft.
    // Skipped when the post already has one (regenerating text must not re-bill an image).
    if (!row.coverImageUrl) void generateCover(row.userId, id)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[Blog] write stage failed:', message)
    await touch(id, { status: 'failed', error: message })
  }
}

export async function getPost(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.id, id), eq(blogPosts.userId, userId)))
    .limit(1)
  return row ?? null
}

export async function listPosts(userId: string) {
  return db
    .select({
      id: blogPosts.id,
      status: blogPosts.status,
      title: blogPosts.title,
      topicInput: blogPosts.topicInput,
      selectedTopic: blogPosts.selectedTopic,
      slug: blogPosts.slug,
      coverImageUrl: blogPosts.coverImageUrl,
      createdAt: blogPosts.createdAt,
      updatedAt: blogPosts.updatedAt,
    })
    .from(blogPosts)
    .where(eq(blogPosts.userId, userId))
    .orderBy(desc(blogPosts.createdAt))
}

// ── editor: save + mark ready ───────────────────────────────────────────────

export interface PostEdits {
  title?: string
  slug?: string
  metaDescription?: string
  keyword?: string
  bodyMd?: string
  coverImageUrl?: string
  coverAlt?: string
}

export type SaveResult =
  | { ok: true; report: PostReport }
  | { ok: false; code: 'NOT_FOUND' | 'BAD_STATE' | 'SLUG_TAKEN' | 'INVALID'; message?: string }

function recheck(post: typeof blogPosts.$inferSelect, over: Partial<typeof blogPosts.$inferSelect>): PostReport {
  const m = { ...post, ...over }
  const outline = m.outline as OutlinePlan | null
  return runChecks({
    title: m.title ?? '',
    metaDescription: m.metaDescription ?? '',
    slug: m.slug ?? '',
    keyword: m.keyword ?? '',
    bodyMd: m.bodyMd ?? '',
    coverAlt: m.coverAlt,
    targetWords: outline?.targetWords ?? null,
    research: (m.research as BlogResearch | null) ?? null,
  })
}

/** Editor save. Only the fields provided change; checks are recomputed from the saved result. */
export async function savePost(userId: string, id: string, edits: PostEdits): Promise<SaveResult> {
  const post = await getPost(userId, id)
  if (!post) return { ok: false, code: 'NOT_FOUND' }
  if (!['awaiting_review', 'ready', 'published'].includes(post.status)) return { ok: false, code: 'BAD_STATE' }

  const patch: Partial<typeof blogPosts.$inferInsert> = {}

  if (edits.title !== undefined) {
    const t = edits.title.trim()
    if (!t || t.length > 140) return { ok: false, code: 'INVALID', message: 'Title is required (max 140 characters).' }
    patch.title = t
  }
  if (edits.slug !== undefined) {
    const s = normalizeSlug(edits.slug).slice(0, 80).replace(/-+$/g, '')
    if (s.length < 3) return { ok: false, code: 'INVALID', message: 'URL slug needs at least 3 letters or numbers.' }
    if (post.status === 'published' && s !== post.slug) {
      return { ok: false, code: 'INVALID', message: 'This post is live, so its URL is locked. Unpublish it first to change the URL.' }
    }
    const clash = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .where(and(eq(blogPosts.userId, userId), eq(blogPosts.slug, s)))
    if (clash.some(r => r.id !== id)) return { ok: false, code: 'SLUG_TAKEN', message: 'You already have a post with that URL slug.' }
    patch.slug = s
  }
  if (edits.metaDescription !== undefined) {
    if (edits.metaDescription.length > 300) return { ok: false, code: 'INVALID', message: 'Meta description is too long.' }
    patch.metaDescription = edits.metaDescription.trim()
  }
  if (edits.keyword !== undefined) {
    if (edits.keyword.length > 80) return { ok: false, code: 'INVALID', message: 'Keyword is too long (max 80).' }
    patch.keyword = edits.keyword.trim()
  }
  if (edits.bodyMd !== undefined) {
    if (edits.bodyMd.length > 60_000) return { ok: false, code: 'INVALID', message: 'Post body is too long.' }
    patch.bodyMd = edits.bodyMd
  }
  if (edits.coverImageUrl !== undefined) {
    const u = edits.coverImageUrl.trim()
    if (u && !/^https:\/\/[^\s"<>]{1,480}$/.test(u)) return { ok: false, code: 'INVALID', message: 'Cover image must be an https link.' }
    patch.coverImageUrl = u || null
  }
  if (edits.coverAlt !== undefined) {
    if (edits.coverAlt.length > 200) return { ok: false, code: 'INVALID', message: 'Alt text is too long (max 200).' }
    patch.coverAlt = edits.coverAlt.trim()
  }

  const report = recheck(post, patch as Partial<typeof blogPosts.$inferSelect>)
  // A live post stays live while edited (the public page updates). Anything else that was
  // edited — including a post marked ready — goes back for a fresh sign-off.
  await touch(id, { ...patch, seoReport: report, status: post.status === 'published' ? 'published' : 'awaiting_review' })
  return { ok: true, report }
}

export async function getBrandSlug(userId: string): Promise<string | null> {
  const [u] = await db.select({ slug: users.brandSlug }).from(users).where(eq(users.id, userId)).limit(1)
  return u?.slug ?? null
}

export type PublishResult =
  | { ok: true; url: string }
  | { ok: false; code: 'NOT_FOUND' | 'BAD_STATE' | 'NO_BRAND_SLUG' | 'BLOCKING_ERRORS' }

/** Make a ready post public at pix60.com/<brand>/<slug>. Needs a claimed brand slug. */
export async function publishPost(userId: string, id: string): Promise<PublishResult> {
  const post = await getPost(userId, id)
  if (!post) return { ok: false, code: 'NOT_FOUND' }
  if (!['ready', 'published'].includes(post.status)) return { ok: false, code: 'BAD_STATE' }
  const brand = await getBrandSlug(userId)
  if (!brand) return { ok: false, code: 'NO_BRAND_SLUG' }
  if (!post.slug || !post.title || !post.bodyMd) return { ok: false, code: 'BAD_STATE' }
  if (recheck(post, {}).errors > 0) return { ok: false, code: 'BLOCKING_ERRORS' }

  await touch(id, { status: 'published', publishedAt: post.publishedAt ?? new Date() })
  return { ok: true, url: postUrl(brand, post.slug) }
}

/** Take a post offline. It goes back to 'ready' and the public URL stops working. */
export async function unpublishPost(userId: string, id: string): Promise<boolean> {
  const post = await getPost(userId, id)
  if (!post || post.status !== 'published') return false
  await touch(id, { status: 'ready' })
  return true
}

export type ReadyResult = { ok: true } | { ok: false; code: 'NOT_FOUND' | 'BAD_STATE' | 'BLOCKING_ERRORS'; errors?: string[] }

/** Sign-off: only allowed when no blocking check fails. */
export async function markReady(userId: string, id: string): Promise<ReadyResult> {
  const post = await getPost(userId, id)
  if (!post) return { ok: false, code: 'NOT_FOUND' }
  if (post.status !== 'awaiting_review') return { ok: false, code: 'BAD_STATE' }
  const report = recheck(post, {})
  if (report.errors > 0) {
    return { ok: false, code: 'BLOCKING_ERRORS', errors: report.checks.filter(c => !c.pass && c.severity === 'error').map(c => c.label) }
  }
  await touch(id, { seoReport: report, status: 'ready' })
  return { ok: true }
}
