import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; sceneId: string }> }
) {
  try {
    const { id, sceneId } = await params
    const body = await req.json() as { narration?: string; content?: Record<string, string> }
    const sceneIdNum = Number(sceneId)

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.motionScenes) return NextResponse.json({ error: 'No motion scenes on this job' }, { status: 400 })

    const scene = job.motionScenes.find(s => s.sceneId === sceneIdNum)
    if (!scene) return NextResponse.json({ error: `Scene ${sceneId} not found` }, { status: 404 })

    const updatedScenes = job.motionScenes.map(s =>
      s.sceneId === sceneIdNum
        ? {
            ...s,
            ...(body.narration != null && { narration: body.narration }),
            ...(body.content != null && { content: { ...s.content, ...body.content } }),
          }
        : s
    )

    writeJob({ ...job, motionScenes: updatedScenes })
    return NextResponse.json({ scene: updatedScenes.find(s => s.sceneId === sceneIdNum) })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
