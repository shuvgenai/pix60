import { NextResponse } from 'next/server'
import { readJobForUser } from '@/lib/state'
import { rerunStage } from '@/lib/orchestrator'
import { getCurrentUserId } from '@/lib/auth'
import { assertJobSafe } from '@/lib/safety-gate'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const { stage, instruction } = await req.json()
    if (!stage || typeof stage !== 'number') {
      return NextResponse.json({ error: 'stage (number) required' }, { status: 400 })
    }
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

    // Check before the rerun touches the job: a blocked publish must leave it (and any earlier
    // publish result) as it was. The publisher checks again as a backstop.
    if (stage === 10) {
      try {
        assertJobSafe(job)
      } catch (e) {
        return NextResponse.json({ error: (e as Error).message, code: 'safety_block' }, { status: 422 })
      }
    }

    // Fire and forget — pipeline runs async
    setImmediate(() => rerunStage(id, stage, instruction ?? undefined))

    return NextResponse.json({ ok: true, jobId: id, fromStage: stage })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
