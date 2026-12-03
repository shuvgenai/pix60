/**
 * Self-host edition: no plans, quotas or publish gates — everything is allowed.
 * The function names/signatures are kept because the orchestrator, publish routes and
 * topic-promote route still call them.
 */

import type { Job } from './schemas'

export type QuotaResult =
  | { allowed: true }
  | { allowed: false; code: 'PLAN_NO_REELS'; plan: string }
  | { allowed: false; code: 'QUOTA_EXCEEDED'; meter: 'decks' | 'reels'; plan: string; used: number; limit: number }

export async function canPublishForUser(_userId: string | null | undefined): Promise<boolean> {
  return true
}

export async function canCreateDeckForUser(_userId: string | null | undefined, _jobs: Job[]): Promise<QuotaResult> {
  return { allowed: true }
}
