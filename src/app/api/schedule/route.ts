import { NextRequest, NextResponse } from 'next/server'
import { readPipeline } from '@/lib/state'
import { updateScheduleTime } from '@/lib/scheduler'

export async function GET() {
  try {
    const pipeline = readPipeline()
    return NextResponse.json({ schedule: pipeline.schedule })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as { time?: string; endTime?: string }

    if (body.time !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(body.time)) {
        return NextResponse.json({ error: 'time must be HH:MM format' }, { status: 400 })
      }
      updateScheduleTime(body.time)
    }

    if (body.endTime !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(body.endTime)) {
        return NextResponse.json({ error: 'endTime must be HH:MM format' }, { status: 400 })
      }
      const { updatePipeline } = await import('@/lib/state')
      updatePipeline(p => ({ ...p, schedule: { ...p.schedule, endTime: body.endTime } }))
    }

    const pipeline = readPipeline()
    return NextResponse.json({ schedule: pipeline.schedule })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
