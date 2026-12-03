import { NextRequest, NextResponse } from 'next/server'
import { readJob, readJobForUser, writeJob } from '@/lib/state'
import { createSeededJob, schedulePipeline } from '@/lib/orchestrator'
import { getCurrentUserId } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: Params) {
  try {
    const { id } = await params
    const sourceJob = readJobForUser(id, await getCurrentUserId())
    if (!sourceJob) {
      return NextResponse.json({ error: `Job ${id} not found` }, { status: 404 })
    }
    if (sourceJob.format !== 'reel') {
      return NextResponse.json({ error: 'Source job is not a reel' }, { status: 400 })
    }
    if (!sourceJob.scripts || sourceJob.scripts.length === 0) {
      return NextResponse.json({ error: 'Source reel has no scripts — cannot fork' }, { status: 400 })
    }

    // Pick topic from source reel
    const topicEntry =
      sourceJob.topics?.find(t => t.selected) ??
      sourceJob.topics?.[0]
    if (!topicEntry) {
      return NextResponse.json({ error: 'Source reel has no topic' }, { status: 400 })
    }
    const topic = {
      title: topicEntry.title,
      evidence: topicEntry.evidence,
      score: topicEntry.score,
    }

    // Generate unique job ID (today + counter if needed)
    const today = new Date().toISOString().split('T')[0]
    let newJobId = today
    let counter = 2
    while (readJob(newJobId)) newJobId = `${today}-${counter++}`

    // Base seeded job (agents 1-3 done, stage 4, no scripts yet)
    const base = await createSeededJob(newJobId, topic)

    // Determine selectedScriptId: use source value, fall back to first script id
    const selectedScriptId =
      sourceJob.selectedScriptId ?? sourceJob.scripts[0].id

    // Build forked job:
    // - format: carousel (no reel fields)
    // - copy scripts verbatim from source reel
    // - mark agents 1-5 done so stage 6 (Binder) runs next, not Content
    // - currentStage: 6
    const ts = new Date().toISOString()
    const forkedJob = {
      ...base,
      format: 'carousel' as const,
      scripts: sourceJob.scripts,
      selectedScriptId,
      agents: base.agents.map(a =>
        a.id === 4 || a.id === 5
          ? { ...a, status: 'done' as const, startedAt: ts, completedAt: ts }
          : a
      ),
      currentStage: 6,
      reelSlots: undefined,
      reelTemplate: undefined,
    }

    writeJob(forkedJob)
    schedulePipeline(newJobId, 6)

    console.log(`[fork-carousel] Forked reel ${id} → carousel ${newJobId}`)
    return NextResponse.json({ jobId: newJobId })
  } catch (err) {
    console.error('[fork-carousel] Error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
