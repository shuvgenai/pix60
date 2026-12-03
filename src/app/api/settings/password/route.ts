import { NextResponse } from 'next/server'
import { getPasswordHash, setPasswordHash, session } from '@/lib/admin-password/store'
import { hashPassword } from '@/lib/admin-password/password'
import { canChangePassword } from '@/lib/admin-password/guard'
import { createLimiter } from '@/lib/admin-password/limiter'
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from '@/lib/admin-password/session'
import { isSameOrigin } from '@/lib/same-origin'
import { requestOrigin } from '@/lib/request-origin'

// Guessing the CURRENT password through this route is limited too (single bucket: only the owner has a session).
const limiter = createLimiter({ windowMs: 60_000, perKey: 5, global: 30, maxKeys: 10, baseLockMs: 60_000, maxLockMs: 900_000 })

// Reaching this route already required a valid session when a password is set (middleware).
export async function GET() {
  return NextResponse.json({ enabled: getPasswordHash() !== null })
}

/** Returns an error response unless the caller may change the password (first-time setup, or correct current password). */
function reauth(current: unknown): NextResponse | null {
  const gate = limiter.check('change')
  if (!gate.ok) {
    return NextResponse.json({ error: 'Too many wrong attempts. Wait a minute.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(gate.retryAfterMs / 1000)) } })
  }
  if (!canChangePassword(getPasswordHash(), current)) {
    limiter.fail('change')
    return NextResponse.json({ error: 'Enter your current password.' }, { status: 403 })
  }
  return null
}

/** PUT { password, current? } sets/changes the password (current is required once one exists). */
export async function PUT(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as { password?: unknown; current?: unknown } | null
  const denied = reauth(body?.current)
  if (denied) return denied
  const pw = typeof body?.password === 'string' ? body.password : ''
  if (pw.length < 8) return NextResponse.json({ error: 'Use at least 8 characters.' }, { status: 400 })
  if (pw.length > 200) return NextResponse.json({ error: 'Password too long.' }, { status: 400 })
  setPasswordHash(hashPassword(pw))
  // Keep the current browser logged in after enabling/changing it.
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

/** DELETE { current } removes the password (no login required afterwards). */
export async function DELETE(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as { current?: unknown } | null
  const denied = reauth(body?.current)
  if (denied) return denied
  setPasswordHash(null)
  return NextResponse.json({ ok: true })
}
