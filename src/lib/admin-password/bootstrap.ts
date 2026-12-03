/**
 * Runs once at server start. Decides how a fresh hosted install gets its admin password:
 *  1. A password already exists            -> nothing to do (any leftover setup token is removed).
 *  2. PIX60_ADMIN_PASSWORD is set (8-200)  -> seed it as the admin password (hashed). Only used while NO password exists,
 *                                            so changing the variable later does not override a password set in Settings.
 *  3. Otherwise                            -> create a one-time setup token and print it; /setup asks for it.
 */
import { hashPassword } from './password.ts'
import { clearSetupToken, ensureSetupToken } from './setup-token.ts'

export type BootstrapResult = 'has-password' | 'seeded-from-env' | 'setup-token'

export function bootstrapAdminAccess(opts: {
  dataDir: string
  envPassword: string | undefined
  getHash: () => string | null
  setHash: (hash: string) => void
  log?: (msg: string) => void
}): BootstrapResult {
  const log = opts.log ?? (() => {})
  if (opts.getHash() !== null) {
    clearSetupToken(opts.dataDir)
    return 'has-password'
  }
  const env = opts.envPassword
  if (env !== undefined && env !== '') {
    if (env.length >= 8 && env.length <= 200) {
      opts.setHash(hashPassword(env))
      clearSetupToken(opts.dataDir)
      log('[Pix60] Admin password set from PIX60_ADMIN_PASSWORD. Sign in at /login.')
      return 'seeded-from-env'
    }
    log('[Pix60] PIX60_ADMIN_PASSWORD ignored: it must be 8-200 characters. Falling back to the setup token.')
  }
  const token = ensureSetupToken(opts.dataDir)
  log(
    [
      '[Pix60] No admin password yet. To claim this install, open /setup and enter this one-time token:',
      `[Pix60]   ${token}`,
      '[Pix60] (also saved in data/.setup-token; it is deleted once the password is set)',
    ].join('\n'),
  )
  return 'setup-token'
}
