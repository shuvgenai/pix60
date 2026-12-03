import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { readJobForUser, updateJob, updatePipeline } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    return NextResponse.json({ job })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!readJobForUser(id, await getCurrentUserId())) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    const patch = await req.json()
    updateJob(id, job => ({ ...job, ...patch }))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!readJobForUser(id, await getCurrentUserId())) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    }
    const jobDir = path.join(process.cwd(), 'data', 'jobs', id)
    fs.rmSync(jobDir, { recursive: true, force: true })
    // Clear activeJobId if this was the active job
    updatePipeline(p => p.activeJobId === id ? { ...p, activeJobId: null } : p)
    return NextResponse.json({ deleted: true, jobId: id })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
