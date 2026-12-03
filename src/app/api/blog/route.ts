import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUserId } from '@/lib/auth'
import { createBlogPost, listPosts } from '@/lib/blog/pipeline'
import { getViewTotals } from '@/lib/blog/analytics'

export async function GET() {
  const userId = await getCurrentUserId()
  const [posts, totals] = await Promise.all([listPosts(userId), getViewTotals(userId)])
  return NextResponse.json({
    posts: posts.map(p => ({ ...p, views: totals[p.id]?.views ?? 0, last7: totals[p.id]?.last7 ?? 0 })),
  })
}

export async function POST(req: NextRequest) {
  const userId = await getCurrentUserId()
  let body: { topic?: unknown; notes?: unknown; useResearch?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const topic = typeof body.topic === 'string' ? body.topic.trim() : ''
  const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
  const useResearch = body.useResearch !== false

  if (topic.length > 300) return NextResponse.json({ error: 'Topic is too long (max 300 characters).' }, { status: 400 })
  if (notes.length > 3000) return NextResponse.json({ error: 'Notes are too long (max 3000 characters).' }, { status: 400 })
  // No typed topic means research-driven mode, which needs research on.
  if (!topic && !useResearch) {
    return NextResponse.json({ error: 'Type a topic, or turn research on so the AI can suggest topics.' }, { status: 400 })
  }

  const id = await createBlogPost(userId, { topic, notes, useResearch })
  return NextResponse.json({ id }, { status: 201 })
}
