/**
 * Blog analytics: privacy-friendly view counting for public posts.
 * - No cookies, no stored IP, no user id. A visitor is an anonymous hash that
 *   rotates every UTC day (sha256 of ip + user-agent + day + server secret).
 * - Bots/crawlers are dropped; the same visitor re-loading a post within 30 minutes
 *   counts once.
 */
import { createHash } from 'crypto'
import { and, eq, gt, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { blogPosts, blogViews } from '../db/schema'
import { appSecret } from '../keys'

const BOT_RE = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|preview|headless|lighthouse|pagespeed|curl|wget|python|node-fetch|axios|go-http|java\/|httpclient|monitor|uptime|pingdom|gtmetrix|scanner|checker|validator/i

export function classifyUa(ua: string): { bot: boolean; device: 'desktop' | 'mobile' | 'tablet' } {
  if (!ua || ua.length < 10 || BOT_RE.test(ua)) return { bot: true, device: 'desktop' }
  if (/ipad|tablet|kindle|silk/i.test(ua)) return { bot: false, device: 'tablet' }
  if (/mobi|android|iphone|ipod/i.test(ua)) return { bot: false, device: 'mobile' }
  return { bot: false, device: 'desktop' }
}

const UTM_NAMES: Record<string, string> = {
  linkedin: 'LinkedIn', twitter: 'X', x: 'X', facebook: 'Facebook', google: 'Google',
  newsletter: 'Newsletter', email: 'Email', reddit: 'Reddit', youtube: 'YouTube',
}

/** Where the visit came from. UTM source wins over the referrer; the site itself counts as Direct. */
export function classifySource(
  referrer: string | null,
  utmSource: string | null,
  ownHost: string,
): { source: string; host: string | null } {
  const utm = (utmSource ?? '').toLowerCase().replace(/[^a-z0-9._ -]/g, '').trim().slice(0, 40)
  let host: string | null = null
  if (referrer) {
    try { host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '').slice(0, 80) } catch { host = null }
  }
  if (utm) return { source: UTM_NAMES[utm] ?? utm, host }
  if (!host) return { source: 'Direct', host: null }

  const own = ownHost.toLowerCase().replace(/^www\./, '')
  if (own && (host === own || host.endsWith(`.${own}`))) return { source: 'Direct', host }
  if (host === 'lnkd.in' || host.endsWith('linkedin.com')) return { source: 'LinkedIn', host }
  if (/(^|\.)google\./.test(host)) return { source: 'Google', host }
  if (host.endsWith('bing.com')) return { source: 'Bing', host }
  if (host.endsWith('duckduckgo.com')) return { source: 'DuckDuckGo', host }
  if (host === 't.co' || host.endsWith('twitter.com') || host === 'x.com') return { source: 'X', host }
  if (host.endsWith('facebook.com') || host === 'fb.com') return { source: 'Facebook', host }
  if (host.endsWith('reddit.com')) return { source: 'Reddit', host }
  if (host === 'news.ycombinator.com') return { source: 'Hacker News', host }
  return { source: host, host }
}

const visitorHash = (ip: string, ua: string) => {
  const day = new Date().toISOString().slice(0, 10)
  const secret = appSecret()
  return createHash('sha256').update(`${ip}|${ua}|${day}|${secret}`).digest('hex').slice(0, 32)
}

export type RecordResult = 'recorded' | 'duplicate' | 'bot'

export async function recordView(input: {
  postId: string
  ip: string
  ua: string
  referrer: string | null
  utmSource: string | null
  country: string | null
  ownHost: string
}): Promise<RecordResult> {
  const { bot, device } = classifyUa(input.ua)
  if (bot) return 'bot'

  const hash = visitorHash(input.ip, input.ua)
  const recent = await db
    .select({ id: blogViews.id })
    .from(blogViews)
    .where(and(
      eq(blogViews.postId, input.postId),
      eq(blogViews.visitorHash, hash),
      gt(blogViews.viewedAt, new Date(Date.now() - 30 * 60_000)),
    ))
    .limit(1)
  if (recent.length > 0) return 'duplicate'

  const { source, host } = classifySource(input.referrer, input.utmSource, input.ownHost)
  const cc = (input.country ?? '').toUpperCase()
  const country = /^[A-Z]{2}$/.test(cc) && cc !== 'XX' && cc !== 'T1' ? cc : null

  await db.insert(blogViews).values({ postId: input.postId, visitorHash: hash, source, referrerHost: host, country, device })
  return 'recorded'
}

// ── reporting ───────────────────────────────────────────────────────────────

export interface PostStats {
  total: number
  visitors: number // distinct daily-anonymous visitors
  last7: number
  series: { day: string; views: number }[] // last 30 days, gaps filled with 0
  sources: { name: string; count: number }[]
  devices: { name: string; count: number }[]
  countries: { name: string; count: number }[]
}

export async function getPostStats(userId: string, postId: string): Promise<PostStats | null> {
  // Ownership: only the post's owner can read its stats.
  const [owned] = await db
    .select({ id: blogPosts.id })
    .from(blogPosts)
    .where(and(eq(blogPosts.id, postId), eq(blogPosts.userId, userId)))
    .limit(1)
  if (!owned) return null

  const [t] = await db
    .select({
      total: sql<number>`count(*)`,
      visitors: sql<number>`count(distinct ${blogViews.visitorHash})`,
      last7: sql<number>`count(*) filter (where ${blogViews.viewedAt} > ${Date.now() - 7 * 86_400_000})`,
    })
    .from(blogViews)
    .where(eq(blogViews.postId, postId))

  const days = await db
    .select({ day: sql<string>`strftime('%Y-%m-%d', ${blogViews.viewedAt} / 1000, 'unixepoch')`, n: sql<number>`count(*)` })
    .from(blogViews)
    .where(and(eq(blogViews.postId, postId), gt(blogViews.viewedAt, new Date(Date.now() - 30 * 86_400_000))))
    .groupBy(sql`1`)
  const byDay = new Map(days.map(d => [d.day, d.n]))
  const series: PostStats['series'] = []
  for (let i = 29; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)
    series.push({ day, views: byDay.get(day) ?? 0 })
  }

  const top = async (col: typeof blogViews.source | typeof blogViews.device | typeof blogViews.country) => {
    const rows = await db
      .select({ name: col, count: sql<number>`count(*)` })
      .from(blogViews)
      .where(and(eq(blogViews.postId, postId), sql`${col} is not null`))
      .groupBy(col)
      .orderBy(sql`count(*) desc`)
      .limit(8)
    return rows.map(r => ({ name: String(r.name), count: r.count }))
  }

  return {
    total: t?.total ?? 0,
    visitors: t?.visitors ?? 0,
    last7: t?.last7 ?? 0,
    series,
    sources: await top(blogViews.source),
    devices: await top(blogViews.device),
    countries: await top(blogViews.country),
  }
}

/** Views per post for the list page: { [postId]: { views, last7 } }. */
export async function getViewTotals(userId: string): Promise<Record<string, { views: number; last7: number }>> {
  const rows = await db
    .select({
      postId: blogViews.postId,
      views: sql<number>`count(*)`,
      last7: sql<number>`count(*) filter (where ${blogViews.viewedAt} > ${Date.now() - 7 * 86_400_000})`,
    })
    .from(blogViews)
    .innerJoin(blogPosts, eq(blogPosts.id, blogViews.postId))
    .where(eq(blogPosts.userId, userId))
    .groupBy(blogViews.postId)
  return Object.fromEntries(rows.map(r => [r.postId, { views: r.views, last7: r.last7 }]))
}
