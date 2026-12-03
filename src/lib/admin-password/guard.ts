import { verifyPassword } from './password.ts'

/**
 * May the caller set/change/remove the admin password?
 * - No password exists yet (default local install): yes — first-time setup.
 * - A password exists: only with the CURRENT password, so a stolen browser session or a stray
 *   request cannot silently lock the owner out or strip the protection.
 */
export function canChangePassword(currentHash: string | null, providedCurrent: unknown): boolean {
  if (currentHash === null) return true
  return typeof providedCurrent === 'string' && providedCurrent.length > 0 && verifyPassword(providedCurrent, currentHash)
}
