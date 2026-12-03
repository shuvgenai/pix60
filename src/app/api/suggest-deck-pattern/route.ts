import { NextRequest, NextResponse } from 'next/server'
import { callHaiku, extractJSON } from '@/lib/claude'

const SYSTEM = `You are a deck pattern selector for Instagram carousels.
Given a content brief, choose the single best deck pattern from this list:

- listicle: Text-led numbered list — tips, how-tos, ranked lists
- stat-led: Big statistic anchors each slide — data-heavy, credibility-driven
- number-led: Large ordinal drives each slide — step-by-step sequences
- vs-comparison: Two-column contrast per slide — before/after, pros/cons, comparisons
- showcase: Image-first with annotation — product demos, visual walkthroughs (needs reference images)
- mixed: AI picks the best layout per slide — varied or multi-format content

Return JSON only. No prose, no code fences.
{"pattern": "<id>", "rationale": "<one sentence max>"}`

const FALLBACK = { pattern: 'listicle', rationale: 'Default layout' }

export async function POST(req: NextRequest) {
  try {
    const { brief } = await req.json()
    if (!brief || typeof brief !== 'string' || brief.trim().length < 5) {
      return NextResponse.json({ error: 'brief required (min 5 chars)' }, { status: 400 })
    }

    const raw = await callHaiku(SYSTEM, `Brief: ${brief.trim()}`)
    const result = extractJSON<{ pattern: string; rationale: string }>(raw)

    const VALID = ['listicle', 'stat-led', 'number-led', 'vs-comparison', 'showcase', 'mixed']
    if (!VALID.includes(result.pattern)) {
      console.warn(`[suggest-deck-pattern] Invalid pattern "${result.pattern}" — falling back to listicle`)
      return NextResponse.json({ ...FALLBACK })
    }

    return NextResponse.json({ pattern: result.pattern, rationale: result.rationale ?? '' })
  } catch (err) {
    console.error('[suggest-deck-pattern] Error:', err)
    // Always return a usable fallback — never block the user
    return NextResponse.json(FALLBACK)
  }
}
