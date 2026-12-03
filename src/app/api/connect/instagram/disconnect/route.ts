import { NextResponse } from 'next/server'
import { eq, and } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { socialConnections } from '@/lib/db/schema'
import { getCurrentUserId } from '@/lib/auth'
import { isSameOrigin } from '@/lib/same-origin'

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  const userId = await getCurrentUserId()
  await db
    .delete(socialConnections)
    .where(and(eq(socialConnections.userId, userId), eq(socialConnections.platform, 'instagram')))

  return NextResponse.redirect(new URL('/connect', req.url), 303)
}
