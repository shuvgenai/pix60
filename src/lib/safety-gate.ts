/**
 * App-side entry to the post safety rules: adds the stored API keys and the job's folder.
 * The rules themselves live in scripts/evals/safety.mjs.
 */
import { checkJobDir } from '../../scripts/evals/job.mjs'
import { assertReport } from '../../scripts/evals/safety.mjs'
import { getKey } from './keys'
import { KEY_CATALOG } from './keys/catalog'
import { getJobDir } from './workspace'
import type { SafetyReport } from './eval-types'
import type { Job } from './schemas'

export function storedSecrets(): string[] {
  return KEY_CATALOG.filter(k => k.kind === 'secret')
    .map(k => getKey(k.name))
    .filter((v): v is string => !!v)
}

export function jobSafety(job: Job): SafetyReport {
  return checkJobDir(job, getJobDir(job.id), storedSecrets())
}

/** Throws an Error named SafetyBlockError when the job must not be published. */
export function assertJobSafe(job: Job): void {
  assertReport(jobSafety(job))
}
