import { NextResponse } from 'next/server'
import { readAnalytics } from '@/lib/analytics'

export async function GET(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  try {
    const { jobId } = await params
    const snapshots = await readAnalytics(jobId)
    return NextResponse.json({ snapshots })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
