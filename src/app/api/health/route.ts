import { NextResponse } from 'next/server'

// Used by the Docker healthcheck and the installer. No DB access on purpose: it only proves the server is up.
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({ ok: true })
}
