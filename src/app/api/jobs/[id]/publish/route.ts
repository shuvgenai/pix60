import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { readJobForUser, writeJob } from '@/lib/state'
import { runPublisher } from '@/lib/agents/publisher'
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
      { platform: 'instagram', code: 'PLAN_NO_PUBLISH', message: 'Upgrade to publish — this deck could be live on Instagram in one click.' },
      { status: 403 }
    )
  }

  // Validate before calling the platform API — bad data here would otherwise
  // surface as a confusing platform-side rejection or an unhandled 500.
  const slides = job.slides ?? []
  const jobDir = getJobDir(id)
  const pngCount = slides.filter(s => s.imagePath && fs.existsSync(path.join(jobDir, s.imagePath))).length
  const captionFile = path.join(jobDir, 'caption.txt')
  const caption = fs.existsSync(captionFile) ? fs.readFileSync(captionFile, 'utf8').trim() : ''

  if (pngCount === 0) {
    const message = 'No rendered slide images found — generate slides first'
    writeJob({ ...job, status: 'failed', error: message })
    return NextResponse.json({ platform: 'instagram', code: 'insufficient_media', message }, { status: 422 })
  }
  if (!caption) {
    const message = 'Caption is empty — cannot publish without caption text'
    writeJob({ ...job, status: 'failed', error: message })
    return NextResponse.json({ platform: 'instagram', code: 'missing_caption', message }, { status: 422 })
  }

  try {
    const result = await runPublisher(job)
    return NextResponse.json({ publishResult: result.publishResult })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[publish] Job ${id} failed:`, err)
    // A safety block is fixable text, not a broken job: leave its status alone.
    if (err instanceof Error && err.name === 'SafetyBlockError') {
      return NextResponse.json({ platform: 'instagram', code: 'safety_block', message }, { status: 422 })
    }
    writeJob({ ...job, status: 'failed', error: message })
    return NextResponse.json({ platform: 'instagram', code: 'publish_failed', message }, { status: 422 })
  }
}
