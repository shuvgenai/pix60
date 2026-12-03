import { NextResponse } from 'next/server'
import { listKeyStatus, setKey, clearKey } from '@/lib/keys'
import { findKeyDef } from '@/lib/keys/catalog'
import { isSameOrigin } from '@/lib/same-origin'
import { requestOrigin } from '@/lib/request-origin'

// GET never returns a raw secret: listKeyStatus() masks 'secret' keys (see keys.test.mjs).
export async function GET(req: Request) {
  return NextResponse.json({ keys: listKeyStatus(), origin: requestOrigin(req) })
}

export async function PUT(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const body = (await req.json().catch(() => null)) as { name?: unknown; value?: unknown } | null
  if (!body || typeof body.name !== 'string' || typeof body.value !== 'string' || !findKeyDef(body.name)) {
    return NextResponse.json({ error: 'Unknown key or bad value' }, { status: 400 })
  }
  if (body.value.length > 4096) return NextResponse.json({ error: 'Value too long' }, { status: 400 })
  setKey(body.name, body.value)
  const state = listKeyStatus().find((k) => k.name === body.name)
  return NextResponse.json({ ok: true, state })
}

export async function DELETE(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: 'Bad origin' }, { status: 403 })
  const name = new URL(req.url).searchParams.get('name')
  if (!name || !findKeyDef(name)) return NextResponse.json({ error: 'Unknown key' }, { status: 400 })
  clearKey(name)
  return NextResponse.json({ ok: true })
}
