import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUserId } from '@/lib/auth'
import { getPostStats } from '@/lib/blog/analytics'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await getCurrentUserId()
  const stats = await getPostStats(userId, id)
  if (!stats) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ stats })
}
