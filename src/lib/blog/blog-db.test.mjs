import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql, eq, desc } from 'drizzle-orm'
import { openDb } from '../db/open.ts'
import {
  LOCAL_USER_ID, blogPosts, blogViews, blogClaps, analyticsSnapshots, socialConnections,
} from '../db/schema.ts'
import { CLAP_CAP } from './clap-math.ts'

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pix60-blogdb-'))
  return openDb(path.join(dir, 'pix60.db'))
}

test('duplicate (userId, slug) is rejected', () => {
  const { db } = fresh()
  db.insert(blogPosts).values({ userId: LOCAL_USER_ID, slug: 'a' }).run()
  assert.throws(() => db.insert(blogPosts).values({ userId: LOCAL_USER_ID, slug: 'a' }).run())
})

test('clap upsert increments and the cap holds (same SQL as claps.ts)', () => {
  const { db } = fresh()
  db.insert(blogPosts).values({ id: 'p', userId: LOCAL_USER_ID }).run()
  for (let i = 0; i < CLAP_CAP + 10; i++) {
    db.insert(blogClaps)
      .values({ postId: 'p', visitorHash: 'v', count: 1 })
      .onConflictDoUpdate({
        target: [blogClaps.postId, blogClaps.visitorHash],
        set: { count: sql`min(${blogClaps.count} + 1, ${CLAP_CAP})`, updatedAt: new Date() },
      })
      .run()
  }
  db.insert(blogClaps).values({ postId: 'p', visitorHash: 'other', count: 2 }).run()
  const [row] = db
    .select({
      total: sql`coalesce(sum(${blogClaps.count}), 0)`,
      mine: sql`coalesce(sum(${blogClaps.count}) filter (where ${blogClaps.visitorHash} = ${'v'}), 0)`,
    })
    .from(blogClaps)
    .where(eq(blogClaps.postId, 'p'))
    .all()
  assert.equal(row.mine, CLAP_CAP)
  assert.equal(row.total, CLAP_CAP + 2)
})

test('view aggregates: last7 filter, distinct visitors, per-day bucket (same SQL as analytics.ts)', () => {
  const { db } = fresh()
  db.insert(blogPosts).values({ id: 'p', userId: LOCAL_USER_ID }).run()
  const day = 86_400_000
  const base = Date.UTC(2026, 10, 20, 12, 0, 0) // 2026-11-20 12:00 UTC
  const now = Date.UTC(2026, 10, 25, 12, 0, 0)
  db.insert(blogViews).values([
    { postId: 'p', visitorHash: 'a', viewedAt: new Date(base) },
    { postId: 'p', visitorHash: 'a', viewedAt: new Date(base + 1000) },
    { postId: 'p', visitorHash: 'b', viewedAt: new Date(now - 2 * day) },
    { postId: 'p', visitorHash: 'c', viewedAt: new Date(now - 30 * day) },
  ]).run()
  const [t] = db
    .select({
      total: sql`count(*)`,
      visitors: sql`count(distinct ${blogViews.visitorHash})`,
      last7: sql`count(*) filter (where ${blogViews.viewedAt} > ${now - 7 * day})`,
    })
    .from(blogViews).where(eq(blogViews.postId, 'p')).all()
  assert.deepEqual({ ...t }, { total: 4, visitors: 3, last7: 3 })
  const days = db
    .select({ day: sql`strftime('%Y-%m-%d', ${blogViews.viewedAt} / 1000, 'unixepoch')`, n: sql`count(*)` })
    .from(blogViews).groupBy(sql`1`).orderBy(sql`1`).all()
  const m = Object.fromEntries(days.map((d) => [d.day, d.n]))
  assert.equal(m['2026-11-20'], 2)
  assert.equal(m['2026-11-23'], 1)
})

test('social connection upsert replaces the row for the same (userId, platform)', () => {
  const { db } = fresh()
  const vals = (tok) => ({ userId: LOCAL_USER_ID, platform: 'instagram', accessToken: tok, platformAccountId: '1' })
  for (const tok of ['t1', 't2']) {
    db.insert(socialConnections).values(vals(tok))
      .onConflictDoUpdate({ target: [socialConnections.userId, socialConnections.platform], set: { accessToken: tok } })
      .run()
  }
  const rows = db.select().from(socialConnections).all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].accessToken, 't2')
})

test('analytics snapshots come back newest first', () => {
  const { db } = fresh()
  db.insert(analyticsSnapshots).values([
    { jobId: 'j', capturedAt: new Date(1000), metrics: { likes: 1 } },
    { jobId: 'j', capturedAt: new Date(2000), metrics: { likes: 2 } },
  ]).run()
  const rows = db.select().from(analyticsSnapshots).where(eq(analyticsSnapshots.jobId, 'j')).orderBy(desc(analyticsSnapshots.capturedAt)).all()
  assert.deepEqual(rows.map((r) => r.metrics.likes), [2, 1])
})
