import { NextResponse } from 'next/server'
import { getKey } from '@/lib/keys'
import { testProvider } from '@/lib/keys/provider-tests'
import { isSameOrigin } from '@/lib/same-origin'

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as { provider?: unknown } | null
  if (!body || typeof body.provider !== 'string') return NextResponse.json({ error: 'provider required' }, { status: 400 })
  return NextResponse.json(await testProvider(body.provider, { getKey }))
}
