import { requestOrigin } from './request-origin.ts'

/**
 * CSRF guard for state-changing route handlers (no CSRF tokens in front of them).
 * Browsers send Origin on every POST/PUT/DELETE; require it to match the host the
 * browser actually used (see requestOrigin — not the server's internal URL).
 */
export function isSameOrigin(req: { url: string; headers: Headers }): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  return origin === requestOrigin(req)
}
