import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUserId } from '@/lib/auth'
import {
  approveTopic, getBrandSlug, getPost, markReady, publishPost, regeneratePost,
  rerateTopic, savePost, unpublishPost, type PostEdits,
} from '@/lib/blog/pipeline'
import { postUrl } from '@/lib/blog/public'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await getCurrentUserId()
  const post = await getPost(userId, id)
  if (!post) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const brandSlug = await getBrandSlug(userId)
  const publicUrl = post.status === 'published' && brandSlug && post.slug ? postUrl(brandSlug, post.slug) : null
  return NextResponse.json({ post, brandSlug, publicUrl })
}

/**
 * POST { action: 'rerate', topic }                      -> edit the topic and re-rate it
 * POST { action: 'approve', index, writeAnyway? }       -> Gate 1: approve one rated candidate
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await getCurrentUserId()
  let body: { action?: unknown; topic?: unknown; index?: unknown; writeAnyway?: unknown; edits?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (body.action === 'rerate') {
    const topic = typeof body.topic === 'string' ? body.topic.trim() : ''
    if (!topic || topic.length > 300) {
      return NextResponse.json({ error: 'Enter a topic (max 300 characters).' }, { status: 400 })
    }
    const ok = await rerateTopic(userId, id, topic)
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (body.action === 'approve') {
    const index = Number(body.index)
    if (!Number.isInteger(index) || index < 0) {
      return NextResponse.json({ error: 'index is required' }, { status: 400 })
    }
    const r = await approveTopic(userId, id, index, body.writeAnyway === true)
    if (r.ok) return NextResponse.json({ ok: true })
    const status = r.code === 'NOT_FOUND' ? 404 : r.code === 'WEAK_NEEDS_CONFIRM' ? 409 : 400
    return NextResponse.json({ error: r.code }, { status })
  }

  if (body.action === 'save') {
    // Whitelist: only known string fields are passed on.
    const raw = (body.edits ?? {}) as Record<string, unknown>
    const edits: PostEdits = {}
    for (const k of ['title', 'slug', 'metaDescription', 'keyword', 'bodyMd', 'coverImageUrl', 'coverAlt'] as const) {
      if (raw[k] !== undefined) {
        if (typeof raw[k] !== 'string') return NextResponse.json({ error: `${k} must be text` }, { status: 400 })
        edits[k] = raw[k] as string
      }
    }
    const r = await savePost(userId, id, edits)
    if (r.ok) return NextResponse.json({ ok: true, report: r.report })
    const status = r.code === 'NOT_FOUND' ? 404 : r.code === 'SLUG_TAKEN' ? 409 : 400
    return NextResponse.json({ error: r.message ?? r.code }, { status })
  }

  if (body.action === 'ready') {
    const r = await markReady(userId, id)
    if (r.ok) return NextResponse.json({ ok: true })
    const status = r.code === 'NOT_FOUND' ? 404 : 400
    return NextResponse.json({ error: r.code, errors: r.errors ?? [] }, { status })
  }

  if (body.action === 'publish') {
    const r = await publishPost(userId, id)
    if (r.ok) return NextResponse.json({ ok: true, url: r.url })
    const status = r.code === 'NOT_FOUND' ? 404 : 400
    return NextResponse.json({ error: r.code }, { status })
  }

  if (body.action === 'unpublish') {
    const ok = await unpublishPost(userId, id)
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'This post is not published.' }, { status: 400 })
  }

  if (body.action === 'regenerate') {
    const ok = await regeneratePost(userId, id)
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Cannot regenerate this post right now.' }, { status: 400 })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
