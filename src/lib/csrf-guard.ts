/**
 * Central cross-site write guard (used by src/middleware.ts for every /api request).
 * A browser always sends Origin on cross-site POST/PUT/PATCH/DELETE; if it is present and is not the
 * address the user is actually on, the request came from another website → block it.
 * No Origin header (curl, the installer, server-to-server) is allowed: not a browser CSRF vector.
 * Public visitor beacons (view counter, claps) are exempt: they are meant to be called from public pages.
 */
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const EXEMPT_PREFIXES = ['/api/blog/view', '/api/blog/clap']

export function isCrossSiteWrite(req: { method: string; path: string; origin: string | null; expected: string }): boolean {
  if (!WRITES.has(req.method.toUpperCase())) return false
  if (!(req.path === '/api' || req.path.startsWith('/api/'))) return false
  if (EXEMPT_PREFIXES.some((p) => req.path === p || req.path.startsWith(p + '/'))) return false
  if (req.origin === null) return false
  return req.origin !== req.expected
}
