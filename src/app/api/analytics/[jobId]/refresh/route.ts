import { NextResponse } from 'next/server'
import { readJobForUser } from '@/lib/state'
import { fetchInstagramInsights, appendSnapshot, type AnalyticsSnapshot } from '@/lib/analytics'
import { getCurrentUserId } from '@/lib/auth'
import { isPublishResultBlocked } from '@/lib/schemas'
import { getKey } from '@/lib/keys'

// Manual-only fetch — no cron, no auto-refresh on page load.
export async function POST(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  try {
    const { jobId } = await params
    const job = readJobForUser(jobId, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.publishResult || isPublishResultBlocked(job.publishResult) || job.publishResult.simulated) {
      return NextResponse.json({ error: 'Job has no real Instagram publish result' }, { status: 400 })
    }
    const accessToken = getKey('META_ACCESS_TOKEN')
    if (!accessToken) {
      return NextResponse.json({ error: 'Set META_ACCESS_TOKEN in Settings → Publishing' }, { status: 400 })
    }

    const capturedAt = new Date().toISOString()
    let snapshot: AnalyticsSnapshot
    try {
      const metrics = await fetchInstagramInsights(job.publishResult.postId, accessToken)
      snapshot = { capturedAt, metrics, error: null }
    } catch (e) {
      // Insights call failed even after the media-node fallback — record the
      // failure, never crash. Row renders "insights unavailable" instead of numbers.
      snapshot = { capturedAt, metrics: null, error: e instanceof Error ? e.message : String(e) }
    }

    await appendSnapshot(jobId, snapshot)
    return NextResponse.json({ snapshot })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
