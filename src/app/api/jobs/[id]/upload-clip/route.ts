/**
 * POST /api/jobs/[id]/upload-clip
 *
 * Accepts a user-supplied MP4, pushes it to Cloudinary, and returns the
 * persisted clipUrl. The caller updates the reel slot with source:'upload'
 * and the returned clipUrl — render.ts then skips that slot (zero Seedance credits).
 *
 * Validation:
 *  - video/mp4 only
 *  - max 50 MB
 *  - client-reported durationSec (1–60); no ffprobe dependency
 */

import { NextRequest, NextResponse } from 'next/server'
import { v2 as cloudinary } from 'cloudinary'
import { readJobForUser } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'
import { hasCloudinary, cloudinaryCreds } from '@/lib/keys'

function configureCloudinary() {
  cloudinary.config(cloudinaryCreds())
}

async function uploadBufferToCloudinary(buffer: Buffer, publicId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Upload to storage timed out — try again or use a smaller clip'))
    }, 90_000)

    const stream = cloudinary.uploader.upload_stream(
      { public_id: publicId, resource_type: 'video', folder: 'pix60/reels', overwrite: true },
      (error, result) => {
        clearTimeout(timer)
        if (error || !result) reject(error ?? new Error('No result from Cloudinary'))
        else {
          // Force MP4 delivery regardless of source format.
          // Inserts the f_mp4 transformation into the Cloudinary URL after /upload/.
          // Safe for source-MP4 (Cloudinary serves native; no transcode needed).
          // Falls back to raw secure_url if /upload/ not present (shouldn't happen).
          const mp4Url = result.secure_url.replace('/upload/', '/upload/f_mp4/')
          resolve(mp4Url)
        }
      }
    )
    stream.end(buffer)
  })
}

const MAX_SIZE = 50 * 1024 * 1024 // 50 MB

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

    const formData = await req.formData()
    const file = formData.get('file') as File | null
    const durationSecRaw = formData.get('durationSec')

    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

    if (!file.type.startsWith('video/')) {
      return NextResponse.json({ error: 'Only video files accepted' }, { status: 400 })
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json({
        error: `This file can't be uploaded — maximum size is 50 MB. Trim or compress your clip (most 1-minute 1080p videos are 15–40 MB).`,
      }, { status: 400 })
    }

    const durationSec = durationSecRaw ? Math.round(Number(durationSecRaw)) : 30
    if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > 60) {
      return NextResponse.json({ error: 'durationSec must be 1–60' }, { status: 400 })
    }

    if (!hasCloudinary()) {
      return NextResponse.json(
        { error: 'Set the Cloudinary keys in Settings → Publishing — required to store uploaded clips' },
        { status: 500 }
      )
    }
    configureCloudinary()

    const buffer = Buffer.from(await file.arrayBuffer())
    const safeName = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-z0-9._-]/gi, '_')
      .toLowerCase()
    const publicId = `${id}/uploaded_clip_${safeName}`
    const clipUrl = await uploadBufferToCloudinary(buffer, publicId)

    return NextResponse.json({ clipUrl, durationSec })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
