import { NextResponse } from 'next/server'

// Self-host edition: single local user, no onboarding redirect. Kept so existing
// callers of GET /api/connect/status keep working.
export async function GET() {
  return NextResponse.json({ shouldRedirect: false })
}
