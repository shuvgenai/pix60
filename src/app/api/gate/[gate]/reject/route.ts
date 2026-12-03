import { NextRequest, NextResponse } from 'next/server'
import { getActiveJobForUser } from '@/lib/state'
import { rejectGate } from '@/lib/orchestrator'
import { getCurrentUserId } from '@/lib/auth'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ gate: string }> }) {
  try {
    const { gate } = await params
    const gateNum = Number(gate)

    if (![1, 2, 3, 4].includes(gateNum)) {
      return NextResponse.json({ error: 'Gate must be 1-4' }, { status: 400 })
    }

    const activeJob = getActiveJobForUser(await getCurrentUserId())
    if (!activeJob) {
      return NextResponse.json({ error: 'No active job' }, { status: 404 })
    }

    if (activeJob.currentGate !== gateNum) {
      return NextResponse.json(
        { error: `Job is at gate ${activeJob.currentGate}, not gate ${gateNum}` },
        { status: 409 }
      )
    }

    await rejectGate(activeJob.id, gateNum)

    return NextResponse.json({ message: `Gate ${gateNum} rejected — re-running stage` })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
