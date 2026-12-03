/**
 * Publish scheduler — minute-tick cron that fires the existing gate-4 approve
 * flow when a job's scheduledPublishAt time is reached. Does not touch the
 * orchestrator's publish logic directly; reuses approveGate exactly as the
 * manual Approve button does.
 *
 * Staleness guard: a schedule overdue by more than STALE_MS is treated as
 * abandoned (e.g. left dangling on a job that was manually published, then
 * later re-run through the pipeline long after the original scheduled time)
 * and is cleared without firing — prevents an unsolicited auto-publish on
 * a re-run cycle that should get its own manual approval.
 */

import * as cron from 'node-cron'
import { listJobs, updateJob } from './state'
import { approveGate } from './orchestrator'

let sweepJob: ReturnType<typeof cron.schedule> | null = null

const STALE_MS = 30 * 60 * 1000 // 30 minutes

export function initPublishScheduler() {
  if (sweepJob) return

  sweepJob = cron.schedule('* * * * *', async () => {
    const now = Date.now()
    const candidates = listJobs().filter(j =>
      j.status === 'awaiting_approval' &&
      j.currentGate === 4 &&
      !!j.scheduledPublishAt &&
      new Date(j.scheduledPublishAt).getTime() <= now
    )

    for (const job of candidates) {
      const overdueMs = now - new Date(job.scheduledPublishAt!).getTime()

      if (overdueMs > STALE_MS) {
        console.log(`[PublishScheduler] Clearing stale schedule for job ${job.id} — overdue by ${Math.round(overdueMs / 60000)} min, not firing`)
        updateJob(job.id, j => ({ ...j, scheduledPublishAt: null }))
        continue
      }

      console.log(`[PublishScheduler] Firing scheduled publish for job ${job.id}`)
      try {
        await approveGate(job.id, 4, {})
      } catch (err) {
        console.error(`[PublishScheduler] approveGate failed for ${job.id}:`, err)
      } finally {
        updateJob(job.id, j => ({ ...j, scheduledPublishAt: null }))
      }
    }
  })

  console.log('[PublishScheduler] Initialized — checking every minute')
}
