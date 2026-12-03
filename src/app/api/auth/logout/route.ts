import { NextResponse } from 'next/server'
import { SESSION_COOKIE } from '@/lib/admin-password/session'
import { isSameOrigin } from '@/lib/same-origin'

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 })
  return res
}
