import { NextResponse } from 'next/server'
import { readProfile } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'
import { isInside } from '@/lib/safe-path'
import fs from 'fs'
import path from 'path'

export async function GET() {
  const profile = readProfile(await getCurrentUserId())
  if (!profile.brandLogoPath) {
    return NextResponse.json({ error: 'No logo' }, { status: 404 })
  }
  // Only ever serve files from the brand folder — brandLogoPath comes from the editable profile.
  const brandDir = path.join(process.cwd(), 'data', 'profile', 'brand')
  const full = path.resolve(process.cwd(), profile.brandLogoPath)
  if (!isInside(brandDir, full) || !/\.(png|jpe?g|svg|webp)$/i.test(full)) {
    return NextResponse.json({ error: 'Logo file not found' }, { status: 404 })
  }
  if (!fs.existsSync(full)) {
    return NextResponse.json({ error: 'Logo file not found' }, { status: 404 })
  }
  const buf = fs.readFileSync(full)
  const ext = path.extname(profile.brandLogoPath).toLowerCase()
  const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.webp' ? 'image/webp' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png'
  return new NextResponse(buf, { headers: { 'Content-Type': mime, 'Cache-Control': 'no-store' } })
}
