/**
 * Server-side data access for PUBLIC blog pages: pix60.com/<brand>/<slug>.
 * Only ever returns posts with status 'published'. Never exposes drafts, research,
 * rating data, or anything about the user beyond the public brand name/color.
 */
import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { blogPosts, users } from '../db/schema'
import { readProfile } from '../state'
import { countWords } from './checks'
import { getKey } from '../keys'

export function siteUrl(): string {
  const raw = getKey('SITE_URL') || 'http://pix60.localhost'
  return raw.replace(/\/+$/, '')
}

export const postUrl = (brand: string, slug: string) => `${siteUrl()}/${brand}/${slug}`
export const brandUrl = (brand: string) => `${siteUrl()}/${brand}`

export interface PublicBrand {
  userId: string
  slug: string
  name: string
  accentColor: string
}

export interface PublicPost {
  id: string
  title: string
  slug: string
  metaDescription: string
  keyword: string
  bodyMd: string
  coverImageUrl: string | null
  coverAlt: string
  publishedAt: Date
  updatedAt: Date
}

const HEX = /^#[0-9a-fA-F]{6}$/

export async function getBrand(slug: string): Promise<PublicBrand | null> {
  const [u] = await db.select({ id: users.id, slug: users.brandSlug }).from(users).where(eq(users.brandSlug, slug)).limit(1)
  if (!u || !u.slug) return null

  let name = u.slug
  let accent = '#000000'
  try {
    const p = readProfile(u.id)
    name = p.brandName || p.name || u.slug
    if (HEX.test(p.accentColor)) accent = p.accentColor
  } catch {
    // profile unreadable on this host -> fall back to the slug, still render the post
  }
  return { userId: u.id, slug: u.slug, name, accentColor: accent }
}

const cols = {
  id: blogPosts.id,
  title: blogPosts.title,
  slug: blogPosts.slug,
  metaDescription: blogPosts.metaDescription,
  keyword: blogPosts.keyword,
  bodyMd: blogPosts.bodyMd,
  coverImageUrl: blogPosts.coverImageUrl,
  coverAlt: blogPosts.coverAlt,
  publishedAt: blogPosts.publishedAt,
  updatedAt: blogPosts.updatedAt,
}

function toPublic(r: Record<keyof typeof cols, unknown>): PublicPost | null {
  if (!r.title || !r.slug || !r.bodyMd || !r.publishedAt) return null
  return {
    id: r.id as string,
    title: r.title as string,
    slug: r.slug as string,
    metaDescription: (r.metaDescription as string | null) ?? '',
    keyword: (r.keyword as string | null) ?? '',
    bodyMd: r.bodyMd as string,
    coverImageUrl: (r.coverImageUrl as string | null) ?? null,
    coverAlt: (r.coverAlt as string | null) ?? '',
    publishedAt: r.publishedAt as Date,
    updatedAt: r.updatedAt as Date,
  }
}

export async function getPublishedPost(userId: string, slug: string): Promise<PublicPost | null> {
  const [row] = await db
    .select(cols)
    .from(blogPosts)
    .where(and(eq(blogPosts.userId, userId), eq(blogPosts.slug, slug), eq(blogPosts.status, 'published')))
    .limit(1)
  return row ? toPublic(row) : null
}

export async function listPublished(userId: string, limit = 100): Promise<PublicPost[]> {
  const rows = await db
    .select(cols)
    .from(blogPosts)
    .where(and(eq(blogPosts.userId, userId), eq(blogPosts.status, 'published')))
    .orderBy(desc(blogPosts.publishedAt))
    .limit(limit)
  return rows.map(toPublic).filter((p): p is PublicPost => p !== null)
}

/** Every live post across all brands, for the sitemap. Public data only. */
export async function listAllPublished(): Promise<{ brand: string; slug: string; updatedAt: Date }[]> {
  const rows = await db
    .select({ brand: users.brandSlug, slug: blogPosts.slug, updatedAt: blogPosts.updatedAt })
    .from(blogPosts)
    .innerJoin(users, eq(users.id, blogPosts.userId))
    .where(eq(blogPosts.status, 'published'))
    .orderBy(desc(blogPosts.publishedAt))
    .limit(5000)
  return rows.filter((r): r is { brand: string; slug: string; updatedAt: Date } => !!r.brand && !!r.slug)
}

export const readingMinutes = (md: string) => Math.max(1, Math.round(countWords(md) / 220))

const plain = (s: string) =>
  s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`>#]/g, '').replace(/\s+/g, ' ').trim()

/** Questions/answers from a "## FAQ" section ("### question" + answer paragraphs), for FAQ schema. */
export function extractFaq(md: string): { q: string; a: string }[] {
  const start = md.search(/^##\s+(faq|frequently asked)/im)
  if (start === -1) return []
  const section = md.slice(start).split('\n').slice(1)
  const out: { q: string; a: string }[] = []
  let q: string | null = null
  let a: string[] = []
  for (const line of section) {
    if (/^##\s+/.test(line)) break // next H2 (e.g. Sources) ends the FAQ
    const h3 = line.match(/^###\s+(.+)/)
    if (h3) {
      if (q && a.join(' ').trim()) out.push({ q: plain(q), a: plain(a.join(' ')) })
      q = h3[1]
      a = []
    } else if (q) a.push(line)
  }
  if (q && a.join(' ').trim()) out.push({ q: plain(q), a: plain(a.join(' ')) })
  return out.slice(0, 8)
}

/** JSON for a <script type="application/ld+json"> tag; '<' escaped so content can never close the tag. */
export const safeJsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')
