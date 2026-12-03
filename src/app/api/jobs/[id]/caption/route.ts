import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { writeJobFile } from '@/lib/workspace'
import { getCurrentUserId } from '@/lib/auth'

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const body = await req.json() as { caption?: string; hashtags?: string[] }

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

    const updated = {
      ...job,
      ...(body.caption != null && { caption: body.caption }),
      ...(body.hashtags != null && { hashtags: body.hashtags }),
    }

    // Rewrite caption.txt
    const captionText = `${updated.caption ?? ''}\n\n${(updated.hashtags ?? []).join(' ')}`
    writeJobFile(id, 'caption.txt', captionText)
    writeJob(updated)

    return NextResponse.json({ caption: updated.caption, hashtags: updated.hashtags })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
