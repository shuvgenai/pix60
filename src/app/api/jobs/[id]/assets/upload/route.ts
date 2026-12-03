import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { v2 as cloudinary } from 'cloudinary'
import { readJobForUser } from '@/lib/state'
import { getJobDir } from '@/lib/workspace'
import { getCurrentUserId } from '@/lib/auth'
import { hasCloudinary, cloudinaryCreds } from '@/lib/keys'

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
    const targetPath = formData.get('path') as string | null // e.g. "assets/images/custom.png"

    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json({ error: 'Only PNG, JPEG, WebP, SVG allowed' }, { status: 400 })
    }

    const MAX_SIZE = 10 * 1024 * 1024 // 10 MB
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: 'File too large (max 10 MB)' }, { status: 400 })
    }

    const safeName = file.name.replace(/[^a-z0-9._-]/gi, '_').toLowerCase()
    const relativePath = targetPath ?? `assets/images/${safeName}`

    // Ensure the path stays within assets/ or slides/ (prefix check)
    if (!relativePath.startsWith('assets/') && !relativePath.startsWith('slides/')) {
      return NextResponse.json({ error: 'Path must be under assets/ or slides/' }, { status: 400 })
    }

    // Security: resolve full path and verify it stays within the job folder
    const jobDir = path.resolve(getJobDir(id))
    const resolvedPath = path.resolve(path.join(jobDir, relativePath))
    if (!resolvedPath.startsWith(jobDir + path.sep) && resolvedPath !== jobDir) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true })
    fs.writeFileSync(resolvedPath, buffer)

    // Optional Cloudinary mirror — only when ?toCloudinary=true AND env vars present
    let cloudinaryUrl: string | undefined
    if (req.nextUrl.searchParams.get('toCloudinary') === 'true') {
      if (hasCloudinary()) {
        cloudinary.config(cloudinaryCreds())
        const publicId = `pix60/${id}/${safeName.replace(/\.[^.]+$/, '')}_${Date.now()}`
        cloudinaryUrl = await new Promise<string>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { public_id: publicId, resource_type: 'image', folder: 'pix60/assets', overwrite: true },
            (error, result) => {
              if (error || !result) reject(error ?? new Error('Cloudinary upload failed'))
              else resolve(result.secure_url)
            }
          )
          stream.end(buffer)
        })
      }
    }

    return NextResponse.json({ path: relativePath, size: file.size, ...(cloudinaryUrl ? { cloudinaryUrl } : {}) })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
