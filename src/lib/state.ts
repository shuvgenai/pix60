import fs from 'fs'
import path from 'path'
import { Job, JobSchema, Pipeline, PipelineSchema, Profile, ProfileSchema, DeckOverrides } from './schemas'
import { isOwnedBy } from './auth'

const DATA = path.join(process.cwd(), 'data')
const PIPELINE_FILE = path.join(DATA, 'pipeline.json')

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

function atomicWrite(filePath: string, data: unknown) {
  ensureDir(path.dirname(filePath))
  const tmp = filePath + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8')
  fs.renameSync(tmp, filePath)
}

export function readPipeline(): Pipeline {
  ensureDir(DATA)
  if (!fs.existsSync(PIPELINE_FILE)) {
    const defaults: Pipeline = {
      activeJobId: null,
      schedule: { enabled: true, time: '07:00', mode: 'auto', nextRun: null },
      lastRun: null,
      version: 1,
    }
    atomicWrite(PIPELINE_FILE, defaults)
    return defaults
  }
  return PipelineSchema.parse(JSON.parse(fs.readFileSync(PIPELINE_FILE, 'utf-8')))
}

export function writePipeline(data: Pipeline) {
  atomicWrite(PIPELINE_FILE, data)
}

export function updatePipeline(updater: (p: Pipeline) => Pipeline) {
  const pipeline = readPipeline()
  writePipeline(updater(pipeline))
}

export function jobDir(jobId: string): string {
  return path.join(DATA, 'jobs', jobId)
}

function writeAuxFiles(job: Job) {
  const dir = jobDir(job.id)

  // status.json — stage states + approvals
  atomicWrite(path.join(dir, 'status.json'), {
    id: job.id,
    date: job.date,
    status: job.status,
    currentGate: job.currentGate,
    currentStage: job.currentStage,
    topic: job.topic,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    error: job.error,
    agents: job.agents,
    selectedTopicId: job.selectedTopicId,
    selectedScriptId: job.selectedScriptId,
  })

  // topic.json — written once topics are generated
  if (job.topics) {
    atomicWrite(path.join(dir, 'topic.json'), {
      topics: job.topics,
      selectedTopicId: job.selectedTopicId,
    })
  }

  // carousel.json — written once slides are rendered
  if (job.slides) {
    atomicWrite(path.join(dir, 'carousel.json'), {
      jobId: job.id,
      topic: job.topic,
      slides: job.slides,
      caption: job.caption,
      hashtags: job.hashtags,
    })
  }
}

export function readJob(jobId: string): Job | null {
  const jobFile = path.join(jobDir(jobId), 'job.json')
  if (!fs.existsSync(jobFile)) return null
  try {
    return JobSchema.parse(JSON.parse(fs.readFileSync(jobFile, 'utf-8')))
  } catch {
    return null
  }
}

export function writeJob(job: Job) {
  const dir = jobDir(job.id)
  ensureDir(dir)
  atomicWrite(path.join(dir, 'job.json'), job)
  writeAuxFiles(job)
}

export function updateJob(jobId: string, updater: (j: Job) => Job) {
  const job = readJob(jobId)
  if (!job) throw new Error(`Job ${jobId} not found`)
  writeJob(updater(job))
}

export function listJobs(): Job[] {
  const jobsDir = path.join(DATA, 'jobs')
  if (!fs.existsSync(jobsDir)) return []
  return fs
    .readdirSync(jobsDir)
    .filter(name => fs.existsSync(path.join(jobsDir, name, 'job.json')))
    .map(name => readJob(name))
    .filter((j): j is Job => j !== null)
    .sort((a, b) => b.date.localeCompare(a.date))
}

export function getActiveJob(): Job | null {
  const pipeline = readPipeline()
  if (!pipeline.activeJobId) return null
  return readJob(pipeline.activeJobId)
}

// ── Ownership-scoped reads (Auth-3c — app-layer, no RLS) ─────────────────────
// API routes should call these instead of the raw functions above whenever a
// request is answering to a specific caller. Orchestrator/scheduler internals
// keep using the raw functions — they operate on an already-resolved job.id,
// not a caller identity.

export function listJobsForUser(userId: string): Job[] {
  return listJobs().filter(j => isOwnedBy(j.userId, userId))
}

export function readJobForUser(jobId: string, userId: string): Job | null {
  const job = readJob(jobId)
  if (!job || !isOwnedBy(job.userId, userId)) return null
  return job
}

export function getActiveJobForUser(userId: string): Job | null {
  const job = getActiveJob()
  if (!job || !isOwnedBy(job.userId, userId)) return null
  return job
}

export function getWorkspacePath() {
  return DATA
}

// ── Archive ───────────────────────────────────────────────────────────────────

export function archiveJob(jobId: string): string {
  const src = jobDir(jobId)
  if (!fs.existsSync(src)) throw new Error(`Job ${jobId} not found`)
  const archiveDir = path.join(DATA, 'jobs', 'archive')
  ensureDir(archiveDir)
  const dest = path.join(archiveDir, `${jobId}-${Date.now()}`)
  fs.renameSync(src, dest)
  return dest
}

// ── Deck Overrides ────────────────────────────────────────────────────────────

export function readDeckOverrides(jobId: string): DeckOverrides {
  const file = path.join(jobDir(jobId), 'deck-overrides.json')
  if (!fs.existsSync(file)) return {}
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')) } catch { return {} }
}

export function writeDeckOverrides(jobId: string, overrides: DeckOverrides): void {
  atomicWrite(path.join(jobDir(jobId), 'deck-overrides.json'), overrides)
}

// ── Profile ───────────────────────────────────────────────────────────────────
// Self-host edition: one user, one profile file. (The old per-user profile files in
// data/profile/users/ are no longer read; the userId arguments are kept for call-site compatibility.)

const PROFILE_FILE = path.join(DATA, 'profile', 'profile.json')

function profileFile(_userId?: string | null): string {
  return PROFILE_FILE
}

export function readProfile(userId?: string | null): Profile {
  const file = profileFile(userId)
  if (!fs.existsSync(file)) {
    return ProfileSchema.parse({})
  }
  try {
    return ProfileSchema.parse(JSON.parse(fs.readFileSync(file, 'utf-8')))
  } catch {
    return ProfileSchema.parse({})
  }
}

export function writeProfile(profile: Profile, userId?: string | null) {
  // userId must come from the caller (getCurrentUserId()), never from
  // profile.userId — that value can originate from a request body.
  atomicWrite(profileFile(userId), profile)
}
