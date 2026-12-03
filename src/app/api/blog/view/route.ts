import { NextRequest, NextResponse } from 'next/server'
import { getBrand, getPublishedPost, siteUrl } from '@/lib/blog/public'
import { recordView } from '@/lib/blog/analytics'

/**
 * Public view beacon, called from the post page. Always answers 204 whatever happens, so it
 * reveals nothing about which posts exist and never breaks the page.
 * Writes only an anonymous daily hash (see analytics.ts); bots and the owner are not counted.
 */

const done = () => new NextResponse(null, { status: 204 })

// Tiny in-memory limiter per client: 60 beacons / minute. Single-instance app, so this is enough.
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
  return h.n > 60
}

const SLUG_RE = /^[a-z0-9-]{1,80}$/

export async function POST(req: NextRequest) {
  try {
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
    if (limited(ip)) return done()

    const body = (await req.json().catch(() => null)) as { brand?: unknown; slug?: unknown; referrer?: unknown; utm?: unknown } | null
    if (!body || typeof body.brand !== 'string' || typeof body.slug !== 'string') return done()
    if (!SLUG_RE.test(body.brand) || !SLUG_RE.test(body.slug)) return done()

    const brand = await getBrand(body.brand)
    if (!brand) return done()
    const post = await getPublishedPost(brand.userId, body.slug)
    if (!post) return done()

    let ownHost = ''
    try { ownHost = new URL(siteUrl()).hostname } catch { /* keep empty */ }

    await recordView({
      postId: post.id,
      ip,
      ua: req.headers.get('user-agent') ?? '',
      referrer: typeof body.referrer === 'string' ? body.referrer.slice(0, 500) : null,
      utmSource: typeof body.utm === 'string' ? body.utm.slice(0, 40) : null,
      country: req.headers.get('cf-ipcountry') ?? req.headers.get('x-vercel-ip-country'),
      ownHost,
    })
  } catch (err) {
    console.error('[blog view] failed:', err instanceof Error ? err.message : err)
  }
  return done()
}
