import path from 'node:path'
import { NextResponse } from 'next/server'
import { getPasswordHash, setPasswordHash, session } from '@/lib/admin-password/store'
import { hashPassword } from '@/lib/admin-password/password'
import { createLimiter } from '@/lib/admin-password/limiter'
import { clearSetupToken, verifySetupToken } from '@/lib/admin-password/setup-token'
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from '@/lib/admin-password/session'
import { isSameOrigin } from '@/lib/same-origin'
import { requestOrigin } from '@/lib/request-origin'

// First-run claim of a hosted install: POST { token, password }. Open to the network on purpose (middleware
// allows it while no password exists), so it is guarded by the one-time token from the server log, a
// same-origin check and a brake on token guessing. Once a password exists this route refuses everything.
const limiter = createLimiter({ windowMs: 60_000, perKey: 5, global: 30, maxKeys: 1000, baseLockMs: 60_000, maxLockMs: 900_000 })

const clientIp = (req: Request) =>
  (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local'

export async function GET() {
  return NextResponse.json({ needsSetup: getPasswordHash() === null })
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  if (getPasswordHash() !== null) return NextResponse.json({ error: 'Already set up. Sign in at /login.' }, { status: 409 })

  const ip = clientIp(req)
  const gate = limiter.check(ip)
  if (!gate.ok) {
    return NextResponse.json({ error: 'Too many attempts. Wait a few minutes.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(gate.retryAfterMs / 1000)) } })
  }

  const body = (await req.json().catch(() => null)) as { token?: unknown; password?: unknown } | null
  const dataDir = path.join(process.cwd(), 'data')
  if (!verifySetupToken(dataDir, body?.token)) {
    limiter.fail(ip)
    return NextResponse.json({ error: 'Wrong setup token. Copy it from the server log or data/.setup-token.' }, { status: 403 })
  }
  const pw = typeof body?.password === 'string' ? body.password : ''
  if (pw.length < 8) return NextResponse.json({ error: 'Use at least 8 characters.' }, { status: 400 })
  if (pw.length > 200) return NextResponse.json({ error: 'Password too long.' }, { status: 400 })

  setPasswordHash(hashPassword(pw))
  clearSetupToken(dataDir)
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
