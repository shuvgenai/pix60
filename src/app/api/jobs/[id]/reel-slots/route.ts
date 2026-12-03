/**
 * GET  /api/jobs/[id]/reel-slots  → returns current reelSlots from job.json
 * PUT  /api/jobs/[id]/reel-slots  → saves updated slots to job.json + reel-slots.json
 */

import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { writeJobFile } from '@/lib/workspace'
import { ReelSlotSchema } from '@/lib/schemas'
import { getCurrentUserId } from '@/lib/auth'
import { z } from 'zod'

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    return NextResponse.json({ slots: job.reelSlots ?? [] })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

    const body = await req.json() as { slots: unknown[] }
    const slots = z.array(ReelSlotSchema).parse(body.slots)

    const updated = { ...job, reelSlots: slots }
    writeJob(updated)
    writeJobFile(id, 'reel-slots.json', JSON.stringify(slots, null, 2))

    return NextResponse.json({ slots })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
