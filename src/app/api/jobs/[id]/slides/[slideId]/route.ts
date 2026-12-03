import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; slideId: string }> }
) {
  try {
    const { id, slideId } = await params
    const slideIdNum = Number(slideId)

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.slides) return NextResponse.json({ error: 'No slides on this job' }, { status: 400 })

    const exists = job.slides.some(s => s.id === slideIdNum)
    if (!exists) return NextResponse.json({ error: `Slide ${slideId} not found` }, { status: 404 })
    if (job.slides.length <= 1) return NextResponse.json({ error: 'Cannot delete last slide' }, { status: 400 })

    const updatedSlides = job.slides.filter(s => s.id !== slideIdNum)
    writeJob({ ...job, slides: updatedSlides })
    return NextResponse.json({ slides: updatedSlides })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; slideId: string }> }
) {
  try {
    const { id, slideId } = await params
    const body = await req.json() as { title?: string; copy?: string; imagePath?: string | null; background?: string | null }
    const slideIdNum = Number(slideId)

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.slides) return NextResponse.json({ error: 'No slides on this job' }, { status: 400 })

    const slide = job.slides.find(s => s.id === slideIdNum)
    if (!slide) return NextResponse.json({ error: `Slide ${slideId} not found` }, { status: 404 })

    const updatedSlides = job.slides.map(s =>
      s.id === slideIdNum
        ? {
            ...s,
            ...(body.title != null && { title: body.title }),
            ...(body.copy != null && { copy: body.copy }),
            ...('imagePath' in body && { imagePath: body.imagePath ?? null }),
            ...('background' in body && { background: body.background ?? null }),
          }
        : s
    )

    // Mirror edit into selected script too
    const updatedScripts = job.scripts?.map(script =>
      script.selected
        ? {
            ...script,
            slides: script.slides.map(ss =>
              ss.id === slideIdNum
                ? { ...ss, ...(body.title != null && { title: body.title }), ...(body.copy != null && { copy: body.copy }) }
                : ss
            ),
          }
        : script
    ) ?? job.scripts

    writeJob({ ...job, slides: updatedSlides, scripts: updatedScripts })
    return NextResponse.json({ slide: updatedSlides.find(s => s.id === slideIdNum) })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
