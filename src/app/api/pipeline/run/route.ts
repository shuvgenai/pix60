import { NextResponse } from 'next/server'
import { readJob, listJobsForUser } from '@/lib/state'
import { startNewJob } from '@/lib/orchestrator'
import { getCurrentUserId } from '@/lib/auth'
import { canCreateDeckForUser } from '@/lib/plans'

export async function POST() {
  try {
    const today = new Date().toISOString().split('T')[0]
    const existing = readJob(today)

    if (existing && existing.status !== 'failed' && existing.status !== 'done') {
      return NextResponse.json(
        { error: `A job already exists for today (${today}) with status: ${existing.status}` },
        { status: 409 }
      )
    }

    const userId = await getCurrentUserId()
    const quota = await canCreateDeckForUser(userId, listJobsForUser(userId))
    if (!quota.allowed) {
      return NextResponse.json(quota, { status: 403 })
    }

    const jobId = await startNewJob()
    return NextResponse.json({ jobId, message: 'Pipeline started' })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
