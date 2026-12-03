// THROWAWAY — retheme job 2026-07-29 to theme_brutalist before rerunning stage 7. Not committed.
// Touches motionTemplateId only — every other field is spread from the existing job, untouched.
import { NextResponse } from 'next/server'
import { readJob, writeJob } from '@/lib/state'

export async function GET() {
  const job = readJob('2026-07-29')
  if (!job) return NextResponse.json({ error: 'job not found' }, { status: 404 })

  const before = job.motionTemplateId
  writeJob({ ...job, motionTemplateId: 'theme_brutalist' })
  const after = readJob('2026-07-29')?.motionTemplateId

  return NextResponse.json({ before, after })
}
