import { NextRequest, NextResponse } from 'next/server'
import { readProfile, writeProfile } from '@/lib/state'
import { ProfileSchema } from '@/lib/schemas'
import { getCurrentUserId } from '@/lib/auth'

export async function GET() {
  const profile = readProfile(await getCurrentUserId())
  return NextResponse.json(profile)
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json()
    const profile = ProfileSchema.parse(body)
    const userId = await getCurrentUserId()
    writeProfile({ ...profile, userId }, userId)
    return NextResponse.json(profile)
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 400 })
  }
}
