import { NextResponse } from 'next/server'
import { listJobsForUser } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function GET() {
  try {
    const jobs = listJobsForUser(await getCurrentUserId())
    return NextResponse.json({ jobs })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
