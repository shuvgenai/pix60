/**
 * Admin-only, cross-tenant blog queries and actions. EVERY caller must run the optional admin password (middleware) first.
 * Additive: reuses the existing pipeline functions for unpublish / retry so behaviour matches
 * what the owner sees in their own dashboard.
 */
import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { blogPosts, blogViews, users } from '../db/schema'
import { regeneratePost, unpublishPost } from './pipeline'
import { postUrl } from './public'

export interface AdminPostRow {
  id: string
  userId: string
  email: string
  brandSlug: string | null
  title: string | null
  slug: string | null
  status: string
  error: string | null
  views: number
  publishedAt: Date | null
  createdAt: Date
  liveUrl: string | null
}

export interface AdminBlogOverview {
  posts: AdminPostRow[]
  totals: { total: number; published: number; inReview: number; failed: number }
  byUser: { userId: string; email: string; posts: number; published: number; views: number }[]
  recentFailures: { id: string; email: string; title: string | null; error: string | null; updatedAt: Date }[]
}

const IN_REVIEW = ['awaiting_review', 'ready']

export async function getAdminBlogOverview(filter: { status?: string; userId?: string }): Promise<AdminBlogOverview> {
  const viewCounts = db
    .select({ postId: blogViews.postId, views: sql<number>`count(*)`.as('views') })
    .from(blogViews)
    .groupBy(blogViews.postId)
    .as('vc')

  const conds = []
  if (filter.status) conds.push(eq(blogPosts.status, filter.status))
  if (filter.userId) conds.push(eq(blogPosts.userId, filter.userId))

  const rows = await db
    .select({
      id: blogPosts.id,
      userId: blogPosts.userId,
      email: users.email,
      brandSlug: users.brandSlug,
      title: blogPosts.title,
      slug: blogPosts.slug,
      status: blogPosts.status,
      error: blogPosts.error,
      views: sql<number>`coalesce(${viewCounts.views}, 0)`,
      publishedAt: blogPosts.publishedAt,
      createdAt: blogPosts.createdAt,
    })
    .from(blogPosts)
    .innerJoin(users, eq(users.id, blogPosts.userId))
    .leftJoin(viewCounts, eq(viewCounts.postId, blogPosts.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(blogPosts.createdAt))
    .limit(500)

  const posts: AdminPostRow[] = rows.map(r => ({
    ...r,
    liveUrl: r.status === 'published' && r.brandSlug && r.slug ? postUrl(r.brandSlug, r.slug) : null,
  }))

  // Totals and per-user usage are always over ALL posts, not the filtered list.
  const all = await db
    .select({
      userId: blogPosts.userId,
      email: users.email,
      status: blogPosts.status,
      views: sql<number>`coalesce(${viewCounts.views}, 0)`,
    })
    .from(blogPosts)
    .innerJoin(users, eq(users.id, blogPosts.userId))
    .leftJoin(viewCounts, eq(viewCounts.postId, blogPosts.id))

  const totals = { total: all.length, published: 0, inReview: 0, failed: 0 }
  const byUserMap = new Map<string, { userId: string; email: string; posts: number; published: number; views: number }>()
  for (const r of all) {
    if (r.status === 'published') totals.published++
    else if (IN_REVIEW.includes(r.status)) totals.inReview++
    else if (r.status === 'failed') totals.failed++
    const u = byUserMap.get(r.userId) ?? { userId: r.userId, email: r.email, posts: 0, published: 0, views: 0 }
    u.posts++
    if (r.status === 'published') u.published++
    u.views += r.views
    byUserMap.set(r.userId, u)
  }
  const byUser = [...byUserMap.values()].sort((a, b) => b.posts - a.posts)

  const failures = await db
    .select({
      id: blogPosts.id,
      email: users.email,
      title: blogPosts.title,
      error: blogPosts.error,
      updatedAt: blogPosts.updatedAt,
    })
    .from(blogPosts)
    .innerJoin(users, eq(users.id, blogPosts.userId))
    .where(eq(blogPosts.status, 'failed'))
    .orderBy(desc(blogPosts.updatedAt))
    .limit(10)

  return { posts, totals, byUser, recentFailures: failures }
}

async function ownerOf(id: string): Promise<string | null> {
  const [r] = await db.select({ userId: blogPosts.userId }).from(blogPosts).where(eq(blogPosts.id, id)).limit(1)
  return r?.userId ?? null
}

export type AdminActionResult = { ok: true } | { ok: false; error: string; status: number }

export async function adminUnpublish(id: string): Promise<AdminActionResult> {
  const owner = await ownerOf(id)
  if (!owner) return { ok: false, error: 'Post not found.', status: 404 }
  const ok = await unpublishPost(owner, id)
  return ok ? { ok: true } : { ok: false, error: 'This post is not published.', status: 400 }
}

export async function adminRetry(id: string): Promise<AdminActionResult> {
  const owner = await ownerOf(id)
  if (!owner) return { ok: false, error: 'Post not found.', status: 404 }
  const ok = await regeneratePost(owner, id)
  return ok ? { ok: true } : { ok: false, error: 'Cannot retry this post right now.', status: 400 }
}

export async function adminDelete(id: string): Promise<AdminActionResult> {
  const owner = await ownerOf(id)
  if (!owner) return { ok: false, error: 'Post not found.', status: 404 }
  await db.delete(blogPosts).where(eq(blogPosts.id, id)) // views (and later claps) cascade
  return { ok: true }
}
