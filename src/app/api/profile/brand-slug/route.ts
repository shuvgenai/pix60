import { NextRequest, NextResponse } from 'next/server'
import { and, eq, ne } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { users } from '@/lib/db/schema'
import { getCurrentUserId } from '@/lib/auth'
import { normalizeSlug, validateBrandSlug } from '@/lib/blog/slug'

/**
 * GET                  -> { slug }                       current user's brand slug (or null)
 * GET ?check=<slug>    -> { slug, available, error }     live availability check for the input box
 * PUT { slug }         -> { slug }                       claim / change the slug
 */

async function isTaken(slug: string, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.brandSlug, slug), ne(users.id, userId)))
    .limit(1)
  return rows.length > 0
}

export async function GET(req: NextRequest) {
  const userId = await getCurrentUserId()
  const check = req.nextUrl.searchParams.get('check')

  if (check !== null) {
    const slug = normalizeSlug(check)
    const error = validateBrandSlug(slug)
    if (error) return NextResponse.json({ slug, available: false, error })
    const taken = await isTaken(slug, userId)
    return NextResponse.json({ slug, available: !taken, error: taken ? 'Already taken.' : null })
  }

  const [row] = await db.select({ slug: users.brandSlug }).from(users).where(eq(users.id, userId)).limit(1)
  return NextResponse.json({ slug: row?.slug ?? null })
}

export async function PUT(req: NextRequest) {
  const userId = await getCurrentUserId()
  let body: { slug?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (typeof body.slug !== 'string') {
    return NextResponse.json({ error: 'slug is required' }, { status: 400 })
  }

  const slug = normalizeSlug(body.slug)
  const error = validateBrandSlug(slug)
  if (error) return NextResponse.json({ error }, { status: 400 })
  if (await isTaken(slug, userId)) {
    return NextResponse.json({ error: 'Already taken.' }, { status: 409 })
  }

  try {
    await db.update(users).set({ brandSlug: slug, updatedAt: new Date() }).where(eq(users.id, userId))
  } catch {
    // unique-constraint race: someone claimed it between the check and the write
    return NextResponse.json({ error: 'Already taken.' }, { status: 409 })
  }
  return NextResponse.json({ slug })
}
