/**
 * Scheduler — wraps node-cron to auto-trigger the pipeline at the configured time.
 * Initialized once from instrumentation.ts on server start.
 */

import * as cron from 'node-cron'
import { readPipeline, updatePipeline } from './state'
import { startNewJob } from './orchestrator'
import { readJob } from './state'

let cronJob: ReturnType<typeof cron.schedule> | null = null

function getNextRunLabel(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const next = new Date()
  next.setHours(h, m, 0, 0)
  if (next <= new Date()) next.setDate(next.getDate() + 1)
  return next.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ` ${time}`
}

export function initScheduler() {
  const pipeline = readPipeline()
  scheduleAt(pipeline.schedule.time)
  console.log(`[Scheduler] Initialized — schedule: ${pipeline.schedule.time} (mode: ${pipeline.schedule.mode})`)
}

export function scheduleAt(time: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) {
    throw new Error(`Invalid schedule time "${time}" — expected HH:MM`)
  }

  if (cronJob) {
    cronJob.stop()
    cronJob = null
  }

  const [hour, minute] = time.split(':').map(Number)
  const expression = `${minute} ${hour} * * *`

  cronJob = cron.schedule(expression, async () => {
    const pipeline = readPipeline()

    if (pipeline.schedule.mode !== 'auto') {
      console.log('[Scheduler] Auto-run skipped — mode is', pipeline.schedule.mode)
      return
    }

    // Don't run if there's already an active job today
    const today = new Date().toISOString().split('T')[0]
    const existingJob = readJob(today)
    if (existingJob && existingJob.status !== 'failed') {
      console.log('[Scheduler] Job already exists for today — skipping')
      return
    }

    console.log('[Scheduler] Auto-triggering pipeline at', new Date().toISOString())
    await startNewJob()
  })

  // Update nextRun in state
  updatePipeline(p => ({
    ...p,
    schedule: { ...p.schedule, time, nextRun: getNextRunLabel(time) },
  }))
}

export function stopScheduler() {
  updatePipeline(p => ({
    ...p,
    schedule: { ...p.schedule, mode: 'stopped', nextRun: null },
  }))
  console.log('[Scheduler] Stopped')
}

export function resumeScheduler() {
  const pipeline = readPipeline()
  updatePipeline(p => ({
    ...p,
    schedule: { ...p.schedule, mode: 'auto', nextRun: getNextRunLabel(pipeline.schedule.time) },
  }))
  console.log('[Scheduler] Resumed')
}

export function updateScheduleTime(time: string) {
  scheduleAt(time)
}
