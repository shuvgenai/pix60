/**
 * Pipeline orchestrator — runs 10 agents sequentially, pausing at 4 gates.
 * Gates: after agent 3 (Topics), 5 (Script), 7 (Slide Design), 9 (QA)
 */

import { Job, AgentRun, ReelSlot, ReelTemplate } from './schemas'
import { getCurrentUserId } from './auth'
import { readJob, writeJob, updatePipeline, readPipeline, listJobs, readProfile, writeProfile } from './state'
import { runResearch } from './agents/research'
import { runTopics } from './agents/topics'
import { runAssetBuilder } from './agents/asset-builder'
import { runContent } from './agents/content'
import { runBinder } from './agents/binder'
import { runSlideDesign } from './agents/slide-design'
import { runCaption } from './agents/caption'
import { runQA } from './agents/qa'
import { runPublisher } from './agents/publisher'
import { runVideoScript } from './agents/video-script'
import { runRender } from './agents/render'
import { runMotionScript } from './agents/motion-script'
import { runTemplateArchitect } from './agents/template-architect'
import { runRewriteCopy } from './agents/rewrite-copy'
import { writeJobFile } from './workspace'
import { canPublishForUser } from './plans'
import { MOTION_TEMPLATES } from './motion-templates'

// Rejects unknown or unapproved (placeholder) motion template ids at the
// point of entry — closes the gap that let 'variant-3' (a Task-1 scaffolding
// placeholder, never meant to be user-selectable) reach a real published job.
function assertApprovedMotionTemplateId(motionTemplateId: string | null | undefined): void {
  if (motionTemplateId == null) return
  const template = MOTION_TEMPLATES[motionTemplateId]
  if (!template) throw new Error(`[MotionDeck] Unknown motionTemplateId: ${motionTemplateId}`)
  if (template.status !== 'approved') {
    throw new Error(`[MotionDeck] motionTemplateId '${motionTemplateId}' is not approved for use (status: ${template.status})`)
  }
}

// Gate: set status to awaiting_approval after these stages
const GATE_AFTER_STAGE: Record<number, number> = { 3: 1, 5: 2, 7: 3, 9: 4 }

// Map stage number → agent runner
type AgentRunner = (job: Job) => Promise<Partial<Job>>
const AGENT_RUNNERS: Record<number, AgentRunner> = {
  1: async (job) => {
    // Schedule agent just records start
    return { startedAt: job.startedAt }
  },
  2: runResearch,
  3: runTopics,
  4: runAssetBuilder,
  5: async (job) => runContent(job),
  6: runBinder,
  7: runSlideDesign,
  8: runCaption,
  9: runQA,
  10: runPublisher,
}

const AGENT_NAMES: Record<number, string> = {
  1: 'Schedule',
  2: 'Research',
  3: 'Topics',
  4: 'Asset Builder',
  5: 'Content',
  6: 'Composer',
  7: 'Slide Design',
  8: 'Caption',
  9: 'QA',
  10: 'Publisher',
}

function now(): string {
  return new Date().toISOString()
}

function setAgentStatus(job: Job, stage: number, status: AgentRun['status'], error?: string): Job {
  return {
    ...job,
    agents: job.agents.map(a =>
      a.id === stage
        ? {
            ...a,
            status,
            startedAt: status === 'running' ? now() : a.startedAt,
            completedAt: ['done', 'failed', 'awaiting_approval'].includes(status) ? now() : a.completedAt,
            error: error ?? a.error,
          }
        : a
    ),
  }
}

function createInitialAgents(): AgentRun[] {
  return Object.entries(AGENT_NAMES).map(([id, name]) => ({
    id: Number(id),
    name,
    status: 'queued' as const,
    startedAt: null,
    completedAt: null,
  }))
}

export async function createJob(date: string): Promise<Job> {
  return {
    id: date,
    userId: await getCurrentUserId(),
    date,
    topic: null,
    status: 'running',
    currentGate: null,
    currentStage: 1,
    startedAt: now(),
    completedAt: null,
    agents: createInitialAgents(),
    researchData: null,
    topics: null,
    selectedTopicId: null,
    scripts: null,
    selectedScriptId: null,
    binding: null,
    slides: null,
    caption: null,
    hashtags: null,
    qaResult: null,
    publishResult: null,
    folderPath: null,
    error: null,
  }
}

// Shared helper — adds the two reel sub-agents to any agent list.
// Called by approveGate (Gate-1 reel) and createReelPendingJob.
function addReelAgents(agents: AgentRun[]): AgentRun[] {
  return [
    ...agents,
    { id: 11, name: 'Reel Agent', status: 'queued' as const, startedAt: null, completedAt: null },
    { id: 12, name: 'Render',       status: 'queued' as const, startedAt: null, completedAt: null },
  ]
}

// Shared helper — adds the Motion Deck sub-agent to any agent list.
// Called by approveGate (Gate-1 motion_deck) and createMotionDeckPendingJob.
function addMotionDeckAgents(agents: AgentRun[]): AgentRun[] {
  return [
    ...agents,
    { id: 13, name: 'Motion Deck Agent', status: 'queued' as const, startedAt: null, completedAt: null },
  ]
}

export async function createSeededJob(
  date: string,
  topic: { title: string; evidence: string; score: number },
  options?: { userImageUrls?: string[]; deckPattern?: string; themeId?: string }
): Promise<Job> {
  const topicEntry = { id: 1, rank: 1, title: topic.title, score: topic.score, evidence: topic.evidence, selected: true }
  const agents = createInitialAgents().map(a =>
    a.id <= 3
      ? { ...a, status: 'done' as const, startedAt: now(), completedAt: now() }
      : a
  )
  return {
    id: date,
    userId: await getCurrentUserId(),
    date,
    topic: topic.title,
    status: 'running',
    currentGate: null,
    currentStage: 4,
    startedAt: now(),
    completedAt: null,
    agents,
    researchData: null,
    topics: [topicEntry],
    selectedTopicId: 1,
    scripts: null,
    selectedScriptId: null,
    binding: null,
    slides: null,
    caption: null,
    hashtags: null,
    qaResult: null,
    publishResult: null,
    folderPath: null,
    error: null,
    userImageUrls: options?.userImageUrls ?? null,
    deckPattern: options?.deckPattern ?? null,
    themeId: options?.themeId ?? null,
  }
}

/**
 * Create a reel job parked at Gate 1. Topic is pre-seeded; the user picks a
 * template on the Reel board tab, then approves to start the reel pipeline.
 * Does NOT seize pipeline.activeJobId — the job waits passively on disk.
 */
export async function createReelPendingJob(
  jobId: string,
  topic: { title: string; evidence: string; score: number },
  options?: { reelTemplate?: string; reelSlots?: ReelSlot[]; userImageUrls?: string[] }
): Promise<Job> {
  const topicEntry = { id: 1, rank: 1, title: topic.title, score: topic.score, evidence: topic.evidence, selected: true }
  const baseAgents = createInitialAgents().map(a =>
    a.id <= 3
      ? { ...a, status: 'done' as const, startedAt: now(), completedAt: now() }
      : a
  )
  return {
    id: jobId,
    userId: await getCurrentUserId(),
    date: jobId.slice(0, 10),
    topic: topic.title,
    status: 'awaiting_approval',
    currentGate: 1,
    currentStage: 3,
    startedAt: now(),
    completedAt: null,
    agents: addReelAgents(baseAgents),
    researchData: null,
    topics: [topicEntry],
    selectedTopicId: 1,
    scripts: null,
    selectedScriptId: null,
    binding: null,
    slides: null,
    caption: null,
    hashtags: null,
    qaResult: null,
    publishResult: null,
    folderPath: null,
    error: null,
    format: 'reel',
    // Pre-set from modal if provided; Gate 1 still allows changing these
    reelTemplate: (options?.reelTemplate as ReelTemplate) ?? null,
    reelSlots: options?.reelSlots ?? null,
    userImageUrls: options?.userImageUrls ?? null,
  }
}

/**
 * Create a motion_deck job parked at Gate 1. Topic is pre-seeded; the user
 * picks a motion template on the Motion Deck board tab, then approves to
 * start the motion deck pipeline. Does NOT seize pipeline.activeJobId — the
 * job waits passively on disk (mirrors createReelPendingJob).
 */
export async function createMotionDeckPendingJob(
  jobId: string,
  topic: { title: string; evidence: string; score: number },
  options?: { motionTemplateId?: string; userImageUrls?: string[] }
): Promise<Job> {
  assertApprovedMotionTemplateId(options?.motionTemplateId)
  const topicEntry = { id: 1, rank: 1, title: topic.title, score: topic.score, evidence: topic.evidence, selected: true }
  const baseAgents = createInitialAgents().map(a =>
    a.id <= 3
      ? { ...a, status: 'done' as const, startedAt: now(), completedAt: now() }
      : a
  )
  return {
    id: jobId,
    userId: await getCurrentUserId(),
    date: jobId.slice(0, 10),
    topic: topic.title,
    status: 'awaiting_approval',
    currentGate: 1,
    currentStage: 3,
    startedAt: now(),
    completedAt: null,
    agents: addMotionDeckAgents(baseAgents),
    researchData: null,
    topics: [topicEntry],
    selectedTopicId: 1,
    scripts: null,
    selectedScriptId: null,
    binding: null,
    slides: null,
    caption: null,
    hashtags: null,
    qaResult: null,
    publishResult: null,
    folderPath: null,
    error: null,
    format: 'motion_deck',
    motionTemplateId: options?.motionTemplateId ?? null,
    userImageUrls: options?.userImageUrls ?? null,
  }
}

// ── Pipeline serialization ────────────────────────────────────────────────────
//
// Only ONE pipeline runs at a time. If a DIFFERENT job is already running,
// the new job is parked as status='pending' (persisted to job.json) and started
// automatically when the active pipeline finishes or fails.
//
// Continuations of the SAME job (gate approvals, reruns) always run immediately
// — they already own the active slot.

function drainQueue(): void {
  const pipeline = readPipeline()
  // Already active — nothing to drain
  if (pipeline.activeJobId) return

  const pending = listJobs()
    .filter(j => j.status === 'pending')
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt)) // oldest first

  if (pending.length === 0) return

  const next = pending[0]
  const fromStage = next.currentStage ?? 1
  updatePipeline(p => ({ ...p, activeJobId: next.id }))
  writeJob({ ...next, status: 'running' })
  console.log(`[Orchestrator] Queue: starting pending job ${next.id} from stage ${fromStage}`)
  setImmediate(() => runPipeline(next.id, fromStage))
}

export function schedulePipeline(jobId: string, fromStage: number): void {
  const pipeline = readPipeline()

  // Same job already owns the slot — continuation (gate approve, rerun, reject).
  // Run immediately without re-checking the lock.
  if (pipeline.activeJobId === jobId) {
    setImmediate(() => runPipeline(jobId, fromStage))
    return
  }

  // A DIFFERENT job is active — check if it is still running
  if (pipeline.activeJobId) {
    const activeJob = readJob(pipeline.activeJobId)
    if (activeJob && activeJob.status === 'running') {
      // Park this job: persist pending state so drainQueue can find it later
      const job = readJob(jobId)
      if (job) {
        writeJob({ ...job, status: 'pending', currentStage: fromStage })
        console.log(`[Orchestrator] Job ${jobId} parked (pending) — ${pipeline.activeJobId} still running`)
      }
      return
    }
  }

  // Slot is free — seize it and run
  updatePipeline(p => ({ ...p, activeJobId: jobId }))
  setImmediate(() => runPipeline(jobId, fromStage))
}

export async function runPipeline(jobId: string, fromStage: number = 1): Promise<void> {
  let job = readJob(jobId)
  if (!job) throw new Error(`Job ${jobId} not found`)

  console.log(`[Orchestrator] Running pipeline for ${jobId} from stage ${fromStage}`)

  try {
  for (let stage = fromStage; stage <= 10; stage++) {
    job = readJob(jobId)!

    const runner = AGENT_RUNNERS[stage]
    if (!runner) continue

    // Mark agent as running
    job = setAgentStatus(job, stage, 'running')
    job = { ...job, currentStage: stage }
    writeJob(job)

    // Publish gate — plan-blocked users still get a complete, downloadable
    // deck; only the platform call is skipped. Never a success, never simulated.
    if (stage === 10 && !(await canPublishForUser(job.userId))) {
      job = setAgentStatus({ ...job, publishResult: { blocked: true, code: 'PLAN_NO_PUBLISH' } }, stage, 'done')
      writeJob(job)
      continue
    }

    try {
      const updates = await runner(job)
      job = readJob(jobId)! // Re-read in case runner wrote to disk
      job = setAgentStatus({ ...job, ...updates }, stage, 'done')
      writeJob(job)
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      console.error(`[Orchestrator] Stage ${stage} failed:`, error)
      job = setAgentStatus(job, stage, 'failed', error)
      job = { ...job, status: 'failed', error }
      writeJob(job)
      return
    }

    // ── Reel-only: Video Script runs after Content (stage 5), before Gate 2 ──
    if (stage === 5 && job.format === 'reel') {
      const failed = await runReelSubAgent(jobId, 11, runVideoScript)
      if (failed) return
      job = readJob(jobId)!
    }

    // ── Motion Deck-only: Motion Script runs after Content (stage 5), before Gate 2 ──
    if (stage === 5 && job.format === 'motion_deck') {
      const failed = await runReelSubAgent(jobId, 13, runMotionScript)
      if (failed) return
      job = readJob(jobId)!
    }

    // ── Reel-only: Render runs after Binder (stage 6), before Slide Design ──
    if (stage === 6 && job.format === 'reel') {
      const failed = await runReelSubAgent(jobId, 12, runRender)
      if (failed) return
      job = readJob(jobId)!
    }

    // Check if this stage triggers a gate
    const gateNum = GATE_AFTER_STAGE[stage]
    if (gateNum) {
      job = readJob(jobId)!
      job = {
        ...job,
        status: 'awaiting_approval',
        currentGate: gateNum,
      }
      // Mark agent as awaiting_approval
      job = setAgentStatus(job, stage, 'awaiting_approval')
      writeJob(job)
      console.log(`[Orchestrator] Paused at Gate ${gateNum} (after stage ${stage})`)
      return // Stop — wait for human approval
    }
  }

  // Pipeline complete
  job = readJob(jobId)!
  job = { ...job, status: 'done', completedAt: now(), currentGate: null }
  writeJob(job)
  console.log(`[Orchestrator] Pipeline complete for ${jobId}`)

  } finally {
    // Release the lock if this job owns it, then start the next pending job.
    // Gate pauses (status='awaiting_approval') keep the lock — pipeline resumes on approve.
    const finalJob = readJob(jobId)
    if (finalJob?.status !== 'awaiting_approval') {
      updatePipeline(p => ({
        ...p,
        activeJobId: p.activeJobId === jobId ? null : p.activeJobId,
        lastRun:     p.activeJobId === jobId ? now()  : p.lastRun,
      }))
      drainQueue()
    }
  }
}

// ── Reel sub-agent runner ─────────────────────────────────────────────────────

async function runReelSubAgent(
  jobId: string,
  agentId: number,
  runner: (job: Job) => Promise<Partial<Job>>,
): Promise<boolean> { // returns true if agent failed (caller should return)
  let job = readJob(jobId)!

  // Skip if already completed (e.g. after a rerun that resumed mid-pipeline)
  const existing = job.agents.find(a => a.id === agentId)
  if (existing?.status === 'done') return false

  job = setAgentStatus(job, agentId, 'running')
  writeJob(job)

  try {
    const updates = await runner(job)
    job = readJob(jobId)!
    job = setAgentStatus({ ...job, ...updates }, agentId, 'done')
    writeJob(job)
    return false
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    console.error(`[Orchestrator] Reel agent ${agentId} failed:`, error)
    const freshJob = readJob(jobId) ?? job
    job = setAgentStatus(freshJob, agentId, 'failed', error)
    job = { ...job, status: 'failed', error }
    writeJob(job)
    return true
  }
}

// Called when user approves a gate
export async function approveGate(
  jobId: string,
  gate: number,
  decision: {
    selectedTopicId?: number
    selectedScriptId?: number
    format?: 'carousel' | 'reel' | 'motion_deck'
    reelTemplate?: string
    reelSlots?: import('./schemas').ReelSlot[]
    motionTemplateId?: string
  }
): Promise<void> {
  let job = readJob(jobId)
  if (!job) throw new Error(`Job ${jobId} not found`)
  if (job.currentGate !== gate) throw new Error(`Job is at gate ${job.currentGate}, not gate ${gate}`)

  // Gate-specific state updates
  const updates: Partial<Job> = { status: 'running', currentGate: null }

  if (gate === 1 && decision.selectedTopicId != null) {
    const selected = job.topics?.find(t => t.id === decision.selectedTopicId)
    if (!selected) throw new Error(`Topic ${decision.selectedTopicId} not found`)
    updates.selectedTopicId = decision.selectedTopicId
    updates.topic = selected.title
    updates.topics = job.topics?.map(t => ({
      ...t,
      selected: t.id === decision.selectedTopicId,
    })) ?? null

    // Reel format — store format choice and slot layout
    const fmt = decision.format ?? job.format ?? 'carousel'
    updates.format = fmt
    if (fmt === 'reel') {
      updates.reelTemplate = (decision.reelTemplate ?? null) as Job['reelTemplate']
      updates.reelSlots = decision.reelSlots ?? null
      // Add reel-only agents (11, 12) only if not already present (forked reel jobs pre-populate them)
      if (!job.agents.some(a => a.id === 11)) {
        updates.agents = addReelAgents(job.agents)
      }
    }

    // Motion Deck format — store chosen template
    if (fmt === 'motion_deck') {
      assertApprovedMotionTemplateId(decision.motionTemplateId)
      updates.motionTemplateId = decision.motionTemplateId ?? job.motionTemplateId ?? null
      // Add motion-deck-only agent (13) only if not already present (pending jobs pre-populate it)
      if (!job.agents.some(a => a.id === 13)) {
        updates.agents = addMotionDeckAgents(job.agents)
      }
    }
  }

  if (gate === 2 && decision.selectedScriptId != null) {
    updates.selectedScriptId = decision.selectedScriptId
    updates.scripts = job.scripts?.map(s => ({
      ...s,
      selected: s.id === decision.selectedScriptId,
    })) ?? null
  }

  // Determine next stage to run from
  const nextStageMap: Record<number, number> = { 1: 4, 2: 6, 3: 8, 4: 10 }
  const nextStage = nextStageMap[gate]

  // Mark gate agent as done
  const gateAgentStage: Record<number, number> = { 1: 3, 2: 5, 3: 7, 4: 9 }
  const gateStage = gateAgentStage[gate]
  job = { ...job, ...updates }
  job = setAgentStatus(job, gateStage, 'done')
  writeJob(job)

  // Gate 2: Template Architect disabled — all decks use standard contentHTML layout.
  // (Re-enable per-job by setting job.deckPattern = 'mixed' before Gate 2 approval.)

  // Continue pipeline asynchronously
  schedulePipeline(jobId, nextStage)
}

// Called when user rejects at a gate — re-runs that stage
export async function rejectGate(jobId: string, gate: number): Promise<void> {
  let job = readJob(jobId)
  if (!job) throw new Error(`Job ${jobId} not found`)

  const rerunStageMap: Record<number, number> = { 1: 3, 2: 5, 3: 7, 4: 9 }
  const rerunFrom = rerunStageMap[gate]

  job = { ...job, status: 'running', currentGate: null }

  // Gate-3 reject re-runs slide design — advance palette to next of 8 variants.
  if (gate === 3) {
    job = { ...job, paletteVariant: ((job.paletteVariant ?? 0) + 1) % 8 }
  }

  // Reset agents from this stage onwards to queued
  job = {
    ...job,
    agents: job.agents.map(a =>
      a.id >= rerunFrom ? { ...a, status: 'queued', startedAt: null, completedAt: null, error: undefined } : a
    ),
  }
  writeJob(job)

  schedulePipeline(jobId, rerunFrom)
}

function clearDownstreamData(fromStage: number): Partial<Job> {
  const c: Partial<Job> = { publishResult: null, scheduledPublishAt: null }
  if (fromStage <= 9) c.qaResult = null
  if (fromStage <= 8) { c.caption = null; c.hashtags = null }
  if (fromStage <= 7) c.slides = null
  if (fromStage <= 6) c.binding = null
  if (fromStage <= 5) { c.scripts = null; c.selectedScriptId = null }
  if (fromStage <= 3) { c.topics = null; c.selectedTopicId = null; c.topic = null }
  if (fromStage <= 2) c.researchData = null
  return c
}

// Re-run a single stage (and continue to next gate). Marks all downstream stages stale.
export async function rerunStage(jobId: string, fromStage: number, instruction?: string): Promise<void> {
  let job = readJob(jobId)
  if (!job) throw new Error(`Job ${jobId} not found`)

  const downstream = clearDownstreamData(fromStage)
  const instructions = instruction
    ? { ...(job.rerunInstructions ?? {}), [String(fromStage)]: instruction }
    : job.rerunInstructions ?? undefined

  job = {
    ...job,
    ...downstream,
    rerunInstructions: instructions ?? null,
    status: 'running',
    currentGate: null,
    currentStage: fromStage,
    agents: job.agents.map(a =>
      a.id >= fromStage
        ? { ...a, status: 'queued' as const, startedAt: null, completedAt: null, error: undefined }
        : a
    ),
  }
  writeJob(job)

  schedulePipeline(jobId, fromStage)
}

export async function startNewJob(): Promise<string> {
  const today = new Date().toISOString().split('T')[0]

  // Use unique ID for same-day re-runs
  let jobId = today
  let counter = 2
  while (readJob(jobId)) {
    jobId = `${today}-${counter++}`
  }

  const job = await createJob(jobId)
  writeJob(job)

  updatePipeline(p => ({ ...p, activeJobId: jobId }))
  schedulePipeline(jobId, 1)

  return jobId
}
