/**
 * Instagram Post Analytics — plain read-only service module, NOT a pipeline agent.
 * No gate, no AgentRun entry, never called from orchestrator.ts.
 *
 * Storage: analytics_snapshots Postgres table (src/lib/db/schema.ts), not the
 * JSON-file design in docs/superpowers/specs/2026-07-06-instagram-post-analytics-design.md —
 * deliberate deviation, table already existed and was the requested target.
 *
 * Zero changes to publisher.ts, orchestrator.ts, schemas.ts's JobSchema, or any
 * existing route/component.
 */

import { eq, desc } from 'drizzle-orm'
import { db } from './db/client'
import { analyticsSnapshots } from './db/schema'

// Pin the Graph API version as a named constant so future version bumps are a one-line change.
const GRAPH_API_VERSION = 'v22.0'

// Deprecated `impressions` metric intentionally omitted — errors/returns nothing
// for CAROUSEL_ALBUM media on current API versions.
const INSIGHTS_METRICS = 'reach,views,saved,likes,comments,shares'

export interface AnalyticsMetrics {
  reach: number | null
  views: number | null
  saved: number | null
  likes: number | null
  comments: number | null
  shares: number | null
  totalInteractions: number | null
}

export interface AnalyticsSnapshot {
  capturedAt: string // ISO timestamp
  metrics: AnalyticsMetrics | null
  error: string | null // set when the fetch failed; metrics is null in that case
}

function sumInteractions(m: Pick<AnalyticsMetrics, 'likes' | 'comments' | 'saved' | 'shares'>): number | null {
  const parts = [m.likes, m.comments, m.saved, m.shares]
  if (parts.every(v => v === null)) return null
  return parts.reduce<number>((sum, v) => sum + (v ?? 0), 0)
}

// Fallback used when the insights call fails (e.g. token lacks instagram_manage_insights
// scope) — partial data from the media node itself beats none.
async function fetchFallbackFields(mediaId: string, accessToken: string): Promise<AnalyticsMetrics> {
  const url = `https://graph.instagram.com/${GRAPH_API_VERSION}/${mediaId}?fields=like_count,comments_count&access_token=${accessToken}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Instagram media fetch failed: HTTP ${res.status}`)
  const data = await res.json()
  const likes = typeof data.like_count === 'number' ? data.like_count : null
  const comments = typeof data.comments_count === 'number' ? data.comments_count : null
  return {
    reach: null, views: null, saved: null,
    likes, comments, shares: null,
    totalInteractions: sumInteractions({ likes, comments, saved: null, shares: null }),
  }
}

export async function fetchInstagramInsights(mediaId: string, accessToken: string): Promise<AnalyticsMetrics> {
  const url = `https://graph.instagram.com/${GRAPH_API_VERSION}/${mediaId}/insights?metric=${INSIGHTS_METRICS}&access_token=${accessToken}`
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Instagram insights fetch failed: HTTP ${res.status}`)
    const data = await res.json()
    const values: Record<string, number> = {}
    for (const item of data.data ?? []) {
      const v = item.values?.[0]?.value ?? item.total_value?.value
      if (typeof v === 'number') values[item.name] = v
    }
    const metrics: AnalyticsMetrics = {
      reach: values.reach ?? null,
      views: values.views ?? null,
      saved: values.saved ?? null,
      likes: values.likes ?? null,
      comments: values.comments ?? null,
      shares: values.shares ?? null,
      totalInteractions: null,
    }
    metrics.totalInteractions = sumInteractions(metrics)
    return metrics
  } catch {
    return fetchFallbackFields(mediaId, accessToken)
  }
}

function rowToSnapshot(row: typeof analyticsSnapshots.$inferSelect): AnalyticsSnapshot {
  return {
    capturedAt: row.capturedAt.toISOString(),
    metrics: (row.metrics as AnalyticsMetrics | null) ?? null,
    error: row.error,
  }
}

export async function readAnalytics(jobId: string): Promise<AnalyticsSnapshot[]> {
  const rows = await db.select().from(analyticsSnapshots)
    .where(eq(analyticsSnapshots.jobId, jobId))
    .orderBy(analyticsSnapshots.capturedAt)
  return rows.map(rowToSnapshot)
}

export async function getLatestSnapshot(jobId: string): Promise<AnalyticsSnapshot | null> {
  const rows = await db.select().from(analyticsSnapshots)
    .where(eq(analyticsSnapshots.jobId, jobId))
    .orderBy(desc(analyticsSnapshots.capturedAt))
    .limit(1)
  return rows.length ? rowToSnapshot(rows[0]) : null
}

export async function appendSnapshot(jobId: string, snapshot: AnalyticsSnapshot): Promise<void> {
  await db.insert(analyticsSnapshots).values({
    jobId,
    capturedAt: new Date(snapshot.capturedAt),
    metrics: snapshot.metrics,
    error: snapshot.error,
  })
}
