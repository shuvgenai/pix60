import { NextRequest, NextResponse } from 'next/server'
import { getBrand, getPublishedPost } from '@/lib/blog/public'
import { classifyUa } from '@/lib/blog/analytics'
import { addClap, clapVisitorHash, getClapState } from '@/lib/blog/claps'

/**
 * Public clap endpoint. Same privacy posture as /api/blog/view: unknown, draft or malformed
 * requests get neutral zeros, so nothing reveals which posts exist. Never writes for bots.
 */
const zeros = () => NextResponse.json({ total: 0, mine: 0 })

// 120 claps / minute per client; single-instance app so in-memory is enough.
const hits = new Map<string, { n: number; reset: number }>()
function limited(key: string): boolean {
  const now = Date.now()
  const h = hits.get(key)
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + 60_000 })
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
    return false
  }
  h.n++
  return h.n > 120
}

const SLUG_RE = /^[a-z0-9-]{1,80}$/

export async function POST(req: NextRequest) {
  try {
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
    const ua = req.headers.get('user-agent') ?? ''
    const body = (await req.json().catch(() => null)) as { brand?: unknown; slug?: unknown } | null
    if (!body || typeof body.brand !== 'string' || typeof body.slug !== 'string') return zeros()
    if (!SLUG_RE.test(body.brand) || !SLUG_RE.test(body.slug)) return zeros()

    const brand = await getBrand(body.brand)
    if (!brand) return zeros()
    const post = await getPublishedPost(brand.userId, body.slug)
    if (!post) return zeros()

    const hash = clapVisitorHash(ip, ua)
    if (limited(ip) || classifyUa(ua).bot) return NextResponse.json(await getClapState(post.id, hash))
    return NextResponse.json(await addClap(post.id, hash))
  } catch (err) {
    console.error('[blog clap] failed:', err instanceof Error ? err.message : err)
    return zeros()
  }
}
