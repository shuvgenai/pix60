import { NextResponse } from 'next/server'
import { readPipeline, updatePipeline, archiveJob } from '@/lib/state'

export async function POST() {
  try {
    const pipeline = readPipeline()
    if (!pipeline.activeJobId) {
      return NextResponse.json({ error: 'No active job to archive' }, { status: 400 })
    }
    const jobId = pipeline.activeJobId
    const dest = archiveJob(jobId)
    updatePipeline(p => ({ ...p, activeJobId: null }))
    return NextResponse.json({ archived: true, jobId, dest })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
