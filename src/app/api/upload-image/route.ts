/**
 * POST /api/upload-image
 *
 * Pre-job image upload — no job ID required.
 * Accepts PNG/JPEG/WebP, uploads to Cloudinary pix60/user-images/, returns { url }.
 * Used by /dashboard/create before a job exists.
 * Requires CLOUDINARY_* env vars.
 */

import { NextRequest, NextResponse } from 'next/server'
import { v2 as cloudinary } from 'cloudinary'
import { hasCloudinary, cloudinaryCreds } from '@/lib/keys'

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MAX_SIZE = 10 * 1024 * 1024 // 10 MB

function configureCloudinary() {
  cloudinary.config(cloudinaryCreds())
}

async function uploadToCloudinary(buffer: Buffer, publicId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { public_id: publicId, resource_type: 'image', folder: 'pix60/user-images', overwrite: true },
      (error, result) => {
        if (error || !result) reject(error ?? new Error('No result from Cloudinary'))
        else resolve(result.secure_url)
      }
    )
    stream.end(buffer)
  })
}

export async function POST(req: NextRequest) {
  try {
    if (!hasCloudinary()) {
      return NextResponse.json(
        { error: 'Image upload requires Cloudinary — set the Cloudinary keys in Settings → Publishing' },
        { status: 500 }
      )
    }

    const formData = await req.formData()
    const file = formData.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: 'Only PNG, JPEG, WebP allowed' }, { status: 400 })
    }
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: `File too large — max 10 MB (got ${(file.size / 1024 / 1024).toFixed(1)} MB)` }, { status: 400 })
    }

    configureCloudinary()
    const buffer = Buffer.from(await file.arrayBuffer())
    const safeName = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-z0-9._-]/gi, '_')
      .toLowerCase()
    const publicId = `${Date.now()}_${safeName}`
    const url = await uploadToCloudinary(buffer, publicId)

    console.log(`[UploadImage] Uploaded ${file.name} → ${url}`)
    return NextResponse.json({ url })
  } catch (err) {
    console.error('[UploadImage] Error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
