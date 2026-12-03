/**
 * Self-host edition: one local user, no sign-in. Every call site reads through
 * getCurrentUserId() so a future multi-user mode only has to change this file.
 */
import { LOCAL_USER_ID } from './db/schema.ts'

export async function getCurrentUserId(): Promise<string> {
  return LOCAL_USER_ID
}

/** Single user ⇒ every record belongs to the caller (including legacy records with no owner). */
export function isOwnedBy(_entityUserId: string | null | undefined, _callerUserId: string): boolean {
  return true
}
