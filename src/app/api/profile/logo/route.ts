import { NextRequest, NextResponse } from 'next/server'
import { readProfile, writeProfile } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'
import fs from 'fs'
import path from 'path'

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const file = form.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'No file' }, { status: 400 })

    const ext = path.extname(file.name).toLowerCase() || '.png'
    const allowed = ['.png', '.jpg', '.jpeg', '.svg', '.webp']
    if (!allowed.includes(ext)) {
      return NextResponse.json({ error: 'File must be PNG, JPG, SVG, or WebP' }, { status: 400 })
    }

    const userId = await getCurrentUserId()

    const dir = path.join(process.cwd(), 'data', 'profile', 'brand')
    fs.mkdirSync(dir, { recursive: true })

    const filename = `logo${ext}`
    const fullPath = path.join(dir, filename)
    const bytes = await file.arrayBuffer()
    fs.writeFileSync(fullPath, Buffer.from(bytes))

    // Store as path relative to project root (cross-platform)
    const relativePath = `data/profile/brand/${filename}`

    const profile = readProfile(userId)
    writeProfile({ ...profile, brandLogoPath: relativePath, userId }, userId)

    return NextResponse.json({ path: relativePath })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
