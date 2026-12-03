/**
 * Claps: anonymous, capped per visitor (see clap-math.ts). Stores only a salted hash, never the IP.
 * The hash is stable (NOT daily) so the 50-clap cap holds for good, unlike the view counter.
 */
import { createHash } from 'node:crypto'
import { eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { blogClaps } from '../db/schema'
import { CLAP_CAP } from './clap-math'
import { appSecret } from '../keys'

export function clapVisitorHash(ip: string, ua: string): string {
  const secret = appSecret()
  return createHash('sha256').update(`${ip}|${ua}|${secret}`).digest('hex').slice(0, 32)
}

export async function getClapState(postId: string, visitorHash: string | null): Promise<{ total: number; mine: number }> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${blogClaps.count}), 0)`,
      mine: sql<number>`coalesce(sum(${blogClaps.count}) filter (where ${blogClaps.visitorHash} = ${visitorHash ?? ''}), 0)`,
    })
    .from(blogClaps)
    .where(eq(blogClaps.postId, postId))
  return { total: row?.total ?? 0, mine: row?.mine ?? 0 }
}

/** One atomic upsert; the database enforces the cap so parallel requests cannot exceed it. */
export async function addClap(postId: string, visitorHash: string): Promise<{ total: number; mine: number }> {
  await db
    .insert(blogClaps)
    .values({ postId, visitorHash, count: 1 })
    .onConflictDoUpdate({
      target: [blogClaps.postId, blogClaps.visitorHash],
      set: { count: sql`min(${blogClaps.count} + 1, ${CLAP_CAP})`, updatedAt: new Date() },
    })
  return getClapState(postId, visitorHash)
}

export async function getClapTotals(postIds: string[]): Promise<Record<string, number>> {
  if (postIds.length === 0) return {}
  const rows = await db
    .select({ postId: blogClaps.postId, total: sql<number>`sum(${blogClaps.count})` })
    .from(blogClaps)
    .where(inArray(blogClaps.postId, postIds))
    .groupBy(blogClaps.postId)
  return Object.fromEntries(rows.map(r => [r.postId, r.total]))
}
