/**
 * Drizzle schema — SQLite (self-host edition).
 *
 * The pipeline itself is file-based (src/lib/state.ts → data/). This database only
 * holds what needs queries: blog posts/views/claps, analytics snapshots, OAuth
 * social connections, one local user row, and the encrypted key/settings store.
 * The legacy multi-tenant Postgres schema lives in drizzle-pg-legacy/.
 */

import { sqliteTable, text, integer, index, unique, primaryKey } from 'drizzle-orm/sqlite-core'

/** The one and only user. Seeded by openDb(); returned by getCurrentUserId(). */
export const LOCAL_USER_ID = 'local-user'

const pk = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID())
const created = () => integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date())
const updated = () =>
  integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date())

export const users = sqliteTable('users', {
  id: pk(),
  email: text('email').notNull(),
  name: text('name'),
  brandSlug: text('brand_slug'), // public blog URL segment: /<brand_slug>/<post-slug>. Rules in src/lib/blog/slug.ts
  createdAt: created(),
  updatedAt: updated(),
}, (t) => ({
  emailUnique: unique('users_email_unique').on(t.email),
  brandSlugUnique: unique('users_brand_slug_unique').on(t.brandSlug),
}))

// ── analytics_snapshots ─────────────────────────────────────────────────────
// Append-only Instagram post analytics (src/lib/analytics.ts). No FK to jobs —
// jobs live in data/jobs/*.json.
export const analyticsSnapshots = sqliteTable('analytics_snapshots', {
  id: pk(),
  jobId: text('job_id').notNull(),
  capturedAt: integer('captured_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
  metrics: text('metrics', { mode: 'json' }), // { reach, views, saved, likes, comments, shares, totalInteractions } | null
  error: text('error'), // set when a fetch failed; metrics is null then
  createdAt: created(),
  updatedAt: updated(),
}, (t) => ({
  jobIdIdx: index('analytics_snapshots_job_id_idx').on(t.jobId),
}))

// ── blog_posts ──────────────────────────────────────────────────────────────
// Blog pipeline state AND the public post, in one row.
// status: researching | rating | awaiting_topic | writing | awaiting_review
//         | ready | published | failed
export const blogPosts = sqliteTable('blog_posts', {
  id: pk(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('researching'),
  error: text('error'),

  topicInput: text('topic_input'),
  notes: text('notes'),
  useResearch: integer('use_research', { mode: 'boolean' }).notNull().default(true),

  research: text('research', { mode: 'json' }),
  candidates: text('candidates', { mode: 'json' }),
  selectedTopic: text('selected_topic', { mode: 'json' }),
  outline: text('outline', { mode: 'json' }),
  seoReport: text('seo_report', { mode: 'json' }),
  qaReport: text('qa_report', { mode: 'json' }),

  title: text('title'),
  slug: text('slug'),
  metaDescription: text('meta_description'),
  keyword: text('keyword'),
  bodyMd: text('body_md'),
  coverImageUrl: text('cover_image_url'),
  coverAlt: text('cover_alt'),
  sources: text('sources', { mode: 'json' }), // [{ title, url }]

  publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => ({
  userIdx: index('blog_posts_user_id_idx').on(t.userId),
  statusIdx: index('blog_posts_status_idx').on(t.status),
  userSlugUnique: unique('blog_posts_user_slug_unique').on(t.userId, t.slug),
}))

// ── blog_views ──────────────────────────────────────────────────────────────
// One row per counted public page view. No IP/cookie/user id; visitor_hash rotates daily.
export const blogViews = sqliteTable('blog_views', {
  id: pk(),
  postId: text('post_id').notNull().references(() => blogPosts.id, { onDelete: 'cascade' }),
  viewedAt: integer('viewed_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
  visitorHash: text('visitor_hash').notNull(),
  source: text('source').notNull().default('Direct'),
  referrerHost: text('referrer_host'),
  country: text('country'),
  device: text('device').notNull().default('desktop'), // desktop | mobile | tablet
}, (t) => ({
  postTimeIdx: index('blog_views_post_time_idx').on(t.postId, t.viewedAt),
  dedupeIdx: index('blog_views_dedupe_idx').on(t.postId, t.visitorHash, t.viewedAt),
}))

// ── blog_claps ──────────────────────────────────────────────────────────────
// One row per (post, anonymous visitor). `count` capped at 50 in code (src/lib/blog/claps.ts).
export const blogClaps = sqliteTable('blog_claps', {
  postId: text('post_id').notNull().references(() => blogPosts.id, { onDelete: 'cascade' }),
  visitorHash: text('visitor_hash').notNull(),
  count: integer('count').notNull().default(0),
  updatedAt: updated(),
}, (t) => ({
  pk: primaryKey({ columns: [t.postId, t.visitorHash] }),
}))

// ── social_connections ──────────────────────────────────────────────────────
// OAuth-connected Instagram/LinkedIn accounts. Tokens encrypted at rest (src/lib/keys/crypto.ts).
export const socialConnections = sqliteTable('social_connections', {
  id: pk(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  platform: text('platform', { enum: ['instagram', 'linkedin'] }).notNull(),
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token'),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
  platformAccountId: text('platform_account_id').notNull(),
  platformAccountName: text('platform_account_name'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => ({
  userPlatformUnique: unique('social_connections_user_id_platform_unique').on(t.userId, t.platform),
  userIdIdx: index('social_connections_user_id_idx').on(t.userId),
}))

// ── app_settings ────────────────────────────────────────────────────────────
// Key/value store. API keys are stored encrypted (src/lib/keys/store.ts).
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: updated(),
})
