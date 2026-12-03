/**
 * POST /api/jobs/[id]/regenerate-clip
 * Body: { slideId: number }
 * Re-runs the Render agent for a single video slot.
 * Returns the updated slot with new clipUrl.
 */

import { NextRequest, NextResponse } from 'next/server'
import { readJob, readJobForUser, writeJob } from '@/lib/state'
import { runRender } from '@/lib/agents/render'
import { ReelSlot } from '@/lib/schemas'
import { getCurrentUserId } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (job.format !== 'reel') return NextResponse.json({ error: 'Not a reel job' }, { status: 400 })

    const body = await req.json() as { slideId: number }
    const { slideId } = body

    const slots = job.reelSlots ?? []
    const slot = slots.find(s => s.slideId === slideId)
    if (!slot) return NextResponse.json({ error: `Slot ${slideId} not found` }, { status: 404 })
    if (slot.mediaType !== 'video') return NextResponse.json({ error: `Slot ${slideId} is not a video slot` }, { status: 400 })

    // Clone job with only the target slot so render.ts processes exactly one clip.
    // render.ts derives its work list from job.reelSlots, so filtering here is sufficient
    // without modifying render.ts. render.ts does intermediate writeJob calls during its
    // work (to persist seedanceTaskId), so those writes will temporarily show only one
    // slot on disk. After render returns we re-read and merge back the full array.
    const singleSlotJob = { ...job, reelSlots: [slot] }
    const updates = await runRender(singleSlotJob)

    // Re-read after render to capture any concurrent edits (text, captions, other slots)
    // that landed on disk during the 5-7 min render window.
    const fresh = readJob(id) ?? job
    const renderedSlot = (updates.reelSlots ?? []).find((s: ReelSlot) => s.slideId === slideId)

    // Base the merge on the fresh on-disk reelSlots, not the pre-render snapshot.
    // If the slot was deleted during render, do not re-add it.
    const baseSlots = fresh.reelSlots ?? slots
    const slotStillExists = baseSlots.some(s => s.slideId === slideId)
    const mergedSlots = slotStillExists && renderedSlot
      ? baseSlots.map(s => (s.slideId === slideId ? renderedSlot : s))
      : baseSlots

    writeJob({ ...fresh, reelSlots: mergedSlots })

    return NextResponse.json({ slot: renderedSlot, merged: slotStillExists })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
