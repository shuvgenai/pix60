import { NextResponse } from 'next/server'
import { jobDir, listJobsForUser } from '@/lib/state'
import { evaluateJobDir, safetyForJobDir, summarize } from '../../../../scripts/evals/job.mjs'
import { getLatestSnapshot } from '@/lib/analytics'
import { getCurrentUserId } from '@/lib/auth'
import { storedSecrets } from '@/lib/safety-gate'
import { isPublishResultBlocked } from '@/lib/schemas'

// Jobs with a real (non-simulated, non-blocked) publishResult qualify — carousel
// and reel both publish as an IG media object with the same postId shape.
export async function GET() {
  try {
    const eligible = listJobsForUser(await getCurrentUserId())
      .filter(j => j.publishResult && !isPublishResultBlocked(j.publishResult) && !j.publishResult.simulated)
    const entries = await Promise.all(eligible.map(async job => ({
      job,
      latestSnapshot: await getLatestSnapshot(job.id),
      // Computed on each request: free code checks, so there is nothing to store or go stale.
      evalScore: evaluateJobDir(jobDir(job.id)),
      safety: safetyForJobDir(jobDir(job.id), storedSecrets()),
    })))
    return NextResponse.json({ entries, evalSummary: summarize(entries.map(e => e.evalScore)) })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
