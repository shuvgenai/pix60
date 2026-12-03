import { NextRequest, NextResponse } from 'next/server'
import { adminDelete, adminRetry, adminUnpublish, type AdminActionResult } from '@/lib/blog/admin'

// Single local user is the admin. The optional admin password (middleware) guards this route in --public mode.
const UUID_RE = /^[0-9a-f-]{36}$/i

async function guard(id: string): Promise<NextResponse | null> {
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Bad id' }, { status: 400 })
  return null
}

const reply = (r: AdminActionResult) =>
  r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })

/** POST { action: 'unpublish' | 'retry' } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const denied = await guard(id)
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null
  if (body?.action === 'unpublish') return reply(await adminUnpublish(id))
  if (body?.action === 'retry') return reply(await adminRetry(id))
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const denied = await guard(id)
  if (denied) return denied
  return reply(await adminDelete(id))
}
