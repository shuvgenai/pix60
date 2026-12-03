import { NextResponse } from 'next/server'
import { readPipeline, getActiveJobForUser } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function GET() {
  try {
    const pipeline = readPipeline()
    const activeJob = getActiveJobForUser(await getCurrentUserId())
    return NextResponse.json({ pipeline, activeJob })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
