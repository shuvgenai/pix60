/**
 * POST /api/jobs/[id]/template-spec
 * OFF-PATH — manually callable only. NOT invoked by the live pipeline.
 *
 * Calls the Template Architect agent for the given job and writes the resulting
 * spec to:
 *   - job.templateSpec  (in job.json, additive field)
 *   - data/jobs/[id]/template-spec.json  (for standalone inspection)
 *
 * Slide Design does NOT read templateSpec — live consumption is a later gated phase.
 * Requires: job must have a selectedScriptId (past Gate 2).
 */

import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { writeJobFile } from '@/lib/workspace'
import { runTemplateArchitect } from '@/lib/agents/template-architect'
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

    const spec = await runTemplateArchitect(job)

    // Write to job.json (additive — does not touch any other field)
    writeJob({ ...job, templateSpec: spec })

    // Write standalone inspection file
    writeJobFile(id, 'template-spec.json', JSON.stringify(spec, null, 2))

    console.log(`[template-spec route] Written for job ${id}`)
    return NextResponse.json({ jobId: id, templateSpec: spec })
  } catch (err) {
    console.error('[template-spec route] Error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
