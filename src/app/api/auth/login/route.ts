import { NextResponse } from 'next/server'
import { getPasswordHash, session } from '@/lib/admin-password/store'
import { verifyPassword } from '@/lib/admin-password/password'
import { createLimiter } from '@/lib/admin-password/limiter'
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from '@/lib/admin-password/session'
import { isSameOrigin } from '@/lib/same-origin'
import { requestOrigin } from '@/lib/request-origin'

// In-memory brake on password guessing: per client address (locks grow 1 → 2 → 4 … 15 min), plus a global
// ceiling. The address comes from X-Forwarded-For, which a direct client can fake — the per-address lock is
// therefore best-effort; the global ceiling and the slow scrypt hash are what hold against a determined guesser.
const limiter = createLimiter({ windowMs: 60_000, perKey: 8, global: 60, maxKeys: 1000, baseLockMs: 60_000, maxLockMs: 900_000 })

const clientIp = (req: Request) =>
  (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local'

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const ip = clientIp(req)
  const gate = limiter.check(ip)
  if (!gate.ok) {
    const secs = Math.ceil(gate.retryAfterMs / 1000)
    return NextResponse.json(
      { error: `Too many attempts. Try again in ${secs > 90 ? Math.ceil(secs / 60) + ' minutes' : secs + ' seconds'}.` },
      { status: 429, headers: { 'Retry-After': String(secs) } },
    )
  }

  const hash = getPasswordHash()
  const body = (await req.json().catch(() => null)) as { password?: unknown } | null
  if (!hash) return NextResponse.json({ ok: true }) // no password set — nothing to log into
  if (!body || typeof body.password !== 'string' || !verifyPassword(body.password, hash)) {
    limiter.fail(ip)
    return NextResponse.json({ error: 'Wrong password' }, { status: 401 })
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, session().sign(), {
    httpOnly: true,
    secure: requestOrigin(req).startsWith('https://'),
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(SESSION_MAX_AGE_MS / 1000),
  })
  return res
}
