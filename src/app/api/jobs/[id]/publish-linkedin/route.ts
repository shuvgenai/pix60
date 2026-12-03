import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { readJobForUser, writeJob } from '@/lib/state'
import { publishToLinkedIn, publishMotionDeckToLinkedIn } from '@/lib/agents/linkedin-publisher'
import { getJobDir } from '@/lib/workspace'
import { getCurrentUserId } from '@/lib/auth'
import { canPublishForUser } from '@/lib/plans'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const job = readJobForUser(id, await getCurrentUserId())
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

  if (!(await canPublishForUser(job.userId))) {
    return NextResponse.json(
      { platform: 'linkedin', code: 'PLAN_NO_PUBLISH', message: 'Upgrade to publish — this deck could be live on LinkedIn in one click.' },
      { status: 403 }
    )
  }

  // Motion Deck publishes a single native video, not multi-image slides —
  // separate validation path, existing slides path below is untouched.
  if (job.format === 'motion_deck') {
    if (!job.finalVideoPath || !fs.existsSync(job.finalVideoPath)) {
      const message = 'Motion Deck video not rendered yet — finalVideoPath missing'
      writeJob({ ...job, linkedInError: message })
      return NextResponse.json({ platform: 'linkedin', code: 'insufficient_media', message }, { status: 422 })
    }
    try {
      const result = await publishMotionDeckToLinkedIn(job)
      return NextResponse.json({ linkedInResult: result })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[publish-linkedin] Motion Deck job ${id} failed:`, err)
      writeJob({ ...job, linkedInError: message })
      return NextResponse.json({ platform: 'linkedin', code: 'publish_failed', message }, { status: 422 })
    }
  }

  // Validate before calling the platform API — bad data here would otherwise
  // surface as a confusing platform-side rejection or an unhandled 500.
  const slides = job.slides ?? []
  const jobDir = getJobDir(id)
  const pngCount = slides.filter(s => s.imagePath && fs.existsSync(path.join(jobDir, s.imagePath))).length
  const captionFile = path.join(jobDir, 'caption.txt')
  const caption = fs.existsSync(captionFile) ? fs.readFileSync(captionFile, 'utf8').trim() : ''

  if (pngCount < 2) {
    const message = `LinkedIn multi-image post requires at least 2 rendered slides; found ${pngCount}`
    writeJob({ ...job, linkedInError: message })
    return NextResponse.json({ platform: 'linkedin', code: 'insufficient_media', message }, { status: 422 })
  }
  if (!caption) {
    const message = 'Caption is empty — cannot publish without caption text'
    writeJob({ ...job, linkedInError: message })
    return NextResponse.json({ platform: 'linkedin', code: 'missing_caption', message }, { status: 422 })
  }

  try {
    const result = await publishToLinkedIn(job)
    return NextResponse.json({ linkedInResult: result })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[publish-linkedin] Job ${id} failed:`, err)
    writeJob({ ...job, linkedInError: message })
    return NextResponse.json({ platform: 'linkedin', code: 'publish_failed', message }, { status: 422 })
  }
}
