import { NextResponse } from 'next/server'
import { readJobForUser, readDeckOverrides, writeDeckOverrides } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    if (!readJobForUser(id, await getCurrentUserId())) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    return NextResponse.json(readDeckOverrides(id))
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    if (!readJobForUser(id, await getCurrentUserId())) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    const overrides = await req.json()
    writeDeckOverrides(id, overrides)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
