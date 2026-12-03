import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { readJobForUser } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
}

// Motion deck's finalVideoPath is stored as an absolute filesystem path (unlike
// slide.imagePath, which is relative to the job dir) — it can't be resolved through
// the generic /files/[...path] route, which expects a relative path. This route
// resolves the path server-side from the job record instead of trusting client input.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const job = readJobForUser(id, await getCurrentUserId())
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
  if (!job.finalVideoPath || !fs.existsSync(job.finalVideoPath)) {
    return NextResponse.json({ error: 'Video not found' }, { status: 404 })
  }

  const ext = path.extname(job.finalVideoPath).toLowerCase()
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
  const stat = fs.statSync(job.finalVideoPath)
  const range = req.headers.get('range')

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range)
    const start = match?.[1] ? parseInt(match[1], 10) : 0
    const end = Math.min(match?.[2] ? parseInt(match[2], 10) : stat.size - 1, stat.size - 1)
    const chunk = fs.readFileSync(job.finalVideoPath).subarray(start, end + 1)

    return new NextResponse(chunk, {
      status: 206,
      headers: {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunk.length),
        'Cache-Control': 'public, max-age=3600',
      },
    })
  }

  const buffer = fs.readFileSync(job.finalVideoPath)
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(stat.size),
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
