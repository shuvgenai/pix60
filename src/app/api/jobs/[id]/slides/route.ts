import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const body = await req.json() as { type?: 'hook' | 'content' | 'cta'; title?: string; copy?: string }

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.slides) return NextResponse.json({ error: 'No slides on this job' }, { status: 400 })

    const maxId = job.slides.reduce((m, s) => Math.max(m, s.id), 0)
    const newSlide = {
      id: maxId + 1,
      type: body.type ?? 'content',
      title: body.title ?? 'New Slide',
      copy: body.copy ?? '',
      assetPath: null,
      imagePath: null,
    }

    const updatedSlides = [...job.slides, newSlide]
    writeJob({ ...job, slides: updatedSlides })
    return NextResponse.json({ slide: newSlide, slides: updatedSlides })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
