import { NextRequest, NextResponse } from 'next/server'
import { getActiveJobForUser, readJobForUser } from '@/lib/state'
import { approveGate } from '@/lib/orchestrator'
import { getCurrentUserId } from '@/lib/auth'
import { assertJobSafe } from '@/lib/safety-gate'

export async function POST(req: NextRequest, { params }: { params: Promise<{ gate: string }> }) {
  try {
    const { gate } = await params
    const gateNum = Number(gate)

    if (![1, 2, 3, 4].includes(gateNum)) {
      return NextResponse.json({ error: 'Gate must be 1-4' }, { status: 400 })
    }

    const body = await req.json() as {
      jobId?: string            // explicit job ID for non-active jobs (e.g. parked reel)
      selectedTopicId?: number
      selectedScriptId?: number
      format?: 'carousel' | 'reel' | 'motion_deck'
      reelTemplate?: string
      reelSlots?: unknown[]
      motionTemplateId?: string
    }

    // Resolve job: explicit jobId (parked reel) or fall back to the caller's active job
    const callerUserId = await getCurrentUserId()
    const job = body.jobId ? readJobForUser(body.jobId, callerUserId) : getActiveJobForUser(callerUserId)
    if (!job) {
      return NextResponse.json({ error: 'No job found' }, { status: 404 })
    }

    if (job.currentGate !== gateNum) {
      return NextResponse.json(
        { error: `Job is at gate ${job.currentGate}, not gate ${gateNum}` },
        { status: 409 }
      )
    }

    // Gate 1 requires topic selection
    if (gateNum === 1 && !body.selectedTopicId) {
      return NextResponse.json({ error: 'selectedTopicId is required for gate 1' }, { status: 400 })
    }

    // Gate 4 leads straight to publishing: refuse here so the job stays at the gate.
    if (gateNum === 4) {
      try {
        assertJobSafe(job)
      } catch (e) {
        return NextResponse.json({ error: (e as Error).message, code: 'safety_block' }, { status: 422 })
      }
    }

    // Gate 2: content already selected by Content Agent — no body param needed

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await approveGate(job.id, gateNum, body as any)

    return NextResponse.json({ message: `Gate ${gateNum} approved — pipeline continuing` })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
