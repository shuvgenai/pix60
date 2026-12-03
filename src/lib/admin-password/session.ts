/** Signed session cookie value: `<expiresAtMs>.<hmacSha256Hex>`. 30-day lifetime. */
import { createHmac, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE = 'pix60_session'
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

/**
 * `salt` should be the current password hash: changing or removing the password then
 * invalidates every existing session cookie instead of leaving them valid for 30 days.
 */
export function createSession(secretB64: string, salt = '') {
  const key = Buffer.concat([Buffer.from(secretB64, 'base64'), Buffer.from(`|${salt}`)])
  const mac = (exp: string) => createHmac('sha256', key).update(exp).digest('hex')

  return {
    sign(now = Date.now()): string {
      const exp = String(now + SESSION_MAX_AGE_MS)
      return `${exp}.${mac(exp)}`
    },
    verify(token: string, now = Date.now()): boolean {
      const [exp, given] = (token ?? '').split('.')
      if (!exp || !given || !/^\d+$/.test(exp) || Number(exp) <= now) return false
      const expected = Buffer.from(mac(exp))
      const actual = Buffer.from(given)
      return expected.length === actual.length && timingSafeEqual(expected, actual)
    },
  }
}
