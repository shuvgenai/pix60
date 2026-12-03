import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { getJobDir } from '@/lib/workspace'
import { isInside, isSafeId } from '@/lib/safe-path'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; path: string[] }> }
) {
  const { id, path: filePath } = await params

  // Security: the id must be a plain folder name, and the file must be strictly inside the job folder
  // (a bare startsWith() let "jobs/x/../../" escape to data/ and read pix60.db / .secret).
  if (!isSafeId(id)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const jobDir = path.resolve(getJobDir(id))
  const requestedPath = path.resolve(path.join(jobDir, ...filePath))
  if (!isInside(jobDir, requestedPath)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (!fs.existsSync(requestedPath)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const ext = path.extname(requestedPath).toLowerCase()
  const mimeTypes: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.txt': 'text/plain',
  }

  const contentType = mimeTypes[ext] ?? 'application/octet-stream'
  const buffer = fs.readFileSync(requestedPath)

  return new NextResponse(buffer, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
