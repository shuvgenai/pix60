/**
 * POST /api/jobs/[id]/rewrite-copy
 * OFF-PATH — manually callable only. NOT invoked by the live pipeline.
 *
 * For each slide in the selected script whose templateSpec layout === 'stat-block',
 * rewrites the title to be a concrete figure extracted from existing copy.
 * All other slides are returned byte-identical.
 *
 * Safety:
 *   - Original slides backed up to data/jobs/[id]/slides-before-rewrite.json before any write.
 *   - Response reports which positions changed and which were skipped (no figure found).
 *
 * Requires: job must have selectedScriptId (past Gate 2) AND job.templateSpec (POST /template-spec first).
 */

import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { writeJobFile } from '@/lib/workspace'
import { runRewriteCopy } from '@/lib/agents/rewrite-copy'
import { getCurrentUserId } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: Params) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) {
      return NextResponse.json({ error: `Job ${id} not found` }, { status: 404 })
    }
    if (!job.selectedScriptId || !job.scripts?.length) {
      return NextResponse.json(
        { error: 'Job has no selected script — must be past Gate 2' },
        { status: 400 },
      )
    }
    if (!job.templateSpec) {
      return NextResponse.json(
        { error: 'Job has no templateSpec — POST /api/jobs/[id]/template-spec first' },
        { status: 400 },
      )
    }

    const script = job.scripts.find(s => s.id === job.selectedScriptId)
    if (!script) {
      return NextResponse.json({ error: 'Selected script not found on job' }, { status: 404 })
    }

    // Back up original slides BEFORE any mutation
    writeJobFile(id, 'slides-before-rewrite.json', JSON.stringify(script.slides, null, 2))
    console.log(`[rewrite-copy route] Backed up ${script.slides.length} original slides for job ${id}`)

    const result = await runRewriteCopy(job)

    // Write updated slides back into job — only the selected script's slides change
    const updatedScripts = job.scripts.map(s =>
      s.id === job.selectedScriptId
        ? { ...s, slides: result.slides }
        : s
    )
    writeJob({ ...job, scripts: updatedScripts })

    console.log(`[rewrite-copy route] Job ${id}: changed=${result.changed}, skipped=${result.skipped}`)

    return NextResponse.json({
      jobId: id,
      changed: result.changed,
      skipped: result.skipped,
      slides: result.slides,
    })
  } catch (err) {
    console.error('[rewrite-copy route] Error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
