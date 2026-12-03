import { NextResponse } from 'next/server'
import { writeJob, readJob, listJobsForUser } from '@/lib/state'
import { createSeededJob, createReelPendingJob, createMotionDeckPendingJob, schedulePipeline } from '@/lib/orchestrator'
import { getCurrentUserId } from '@/lib/auth'
import { canCreateDeckForUser } from '@/lib/plans'

export async function POST(req: Request) {
  try {
    const { title, evidence, score, format, reelTemplate, reelSlots, userImageUrls, deckPattern, motionTemplateId } = await req.json()
    if (!title) return NextResponse.json({ error: 'title required' }, { status: 400 })

    const today = new Date().toISOString().split('T')[0]
    const parked = format === 'reel' || format === 'motion_deck'
    const base = parked ? `${today}-parked` : today

    let jobId = parked ? `${base}-1` : base
    let counter = 2
    while (readJob(jobId)) jobId = `${base}-${counter++}`

    const topic = {
      title: String(title),
      evidence: String(evidence ?? ''),
      score: Number(score ?? 80),
    }

    const imgUrls = Array.isArray(userImageUrls) && userImageUrls.length > 0
      ? userImageUrls.map(String)
      : undefined

    if (format === 'reel') {
      // Reel: park at Gate 1. Template + slots optionally pre-set by the modal.
      const job = await createReelPendingJob(jobId, topic, { reelTemplate, reelSlots, userImageUrls: imgUrls })
      writeJob(job)
      return NextResponse.json({ jobId })
    }

    if (format === 'motion_deck') {
      // Motion Deck: park at Gate 1. Template optionally pre-set.
      const job = await createMotionDeckPendingJob(jobId, topic, { motionTemplateId, userImageUrls: imgUrls })
      writeJob(job)
      return NextResponse.json({ jobId })
    }

    // Carousel: seeded job starting at stage 4, goes through serialized scheduler.
    const userId = await getCurrentUserId()
    const quota = await canCreateDeckForUser(userId, listJobsForUser(userId))
    if (!quota.allowed) {
      return NextResponse.json(quota, { status: 403 })
    }

    const job = await createSeededJob(jobId, topic, { userImageUrls: imgUrls, deckPattern: deckPattern ?? undefined })
    writeJob(job)
    schedulePipeline(jobId, 4)

    return NextResponse.json({ jobId })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
