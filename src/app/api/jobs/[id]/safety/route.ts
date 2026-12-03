import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { jobSafety } from '@/lib/safety-gate'
import { getCurrentUserId } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

async function load(id: string) {
  const job = readJobForUser(id, await getCurrentUserId())
  if (!job) return null
  return { job, report: jobSafety(job) }
}

const notFound = () => NextResponse.json({ error: 'Job not found' }, { status: 404 })

export async function GET(_req: NextRequest, { params }: Params) {
  const found = await load((await params).id)
  return found ? NextResponse.json(found.report) : notFound()
}

// "Publish anyway": saves the hash of the exact text the user saw. Never overrides a hard block.
export async function POST(req: NextRequest, { params }: Params) {
  const body = await req.json().catch(() => null)
  const found = await load((await params).id)
  if (!found) return notFound()
  const { job, report } = found
  if (report.findings.some(f => f.level === 'block')) {
    return NextResponse.json({ error: 'This post has a problem that cannot be overridden. Fix the text.' }, { status: 422 })
  }
  if (body?.hash !== report.hash) {
    return NextResponse.json({ error: 'The text changed. Review it again.' }, { status: 409 })
  }
  writeJob({ ...job, safetyAck: report.hash })
  return NextResponse.json({ ...report, confirmed: report.status === 'needs-confirm' })
}
