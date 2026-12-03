import { NextRequest, NextResponse } from 'next/server'
import { stopScheduler, resumeScheduler } from '@/lib/scheduler'
import { readPipeline } from '@/lib/state'

export async function POST(req: NextRequest) {
  try {
    const { action } = await req.json() as { action: 'stop' | 'resume' }

    if (action === 'stop') {
      stopScheduler()
      return NextResponse.json({ mode: 'stopped' })
    }

    if (action === 'resume') {
      resumeScheduler()
      const pipeline = readPipeline()
      return NextResponse.json({ mode: 'auto', nextRun: pipeline.schedule.nextRun })
    }

    return NextResponse.json({ error: 'action must be "stop" or "resume"' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
