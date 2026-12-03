import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDb } from './open.ts'
import { blogPosts, blogClaps, LOCAL_USER_ID } from './schema.ts'
import { eq } from 'drizzle-orm'

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pix60-db-'))
  return path.join(dir, 'pix60.db')
}

test('fresh DB gets all tables and exactly one seeded local user', () => {
  const { sqlite } = openDb(tmpFile())
  const tables = sqlite
    .prepare("select name from sqlite_master where type='table'")
    .all()
    .map((r) => r.name)
  for (const t of ['users', 'blog_posts', 'blog_views', 'blog_claps', 'analytics_snapshots', 'social_connections', 'app_settings']) {
    assert.ok(tables.includes(t), `missing table ${t}`)
  }
  const users = sqlite.prepare('select id from users').all()
  assert.deepEqual(users, [{ id: LOCAL_USER_ID }])
  sqlite.close()
})

test('re-opening an existing DB keeps rows and does not duplicate the user', () => {
  const file = tmpFile()
  const first = openDb(file)
  first.db.insert(blogPosts).values({ id: 'p1', userId: LOCAL_USER_ID, title: 'Hello' }).run()
  first.sqlite.close()

  const second = openDb(file)
  const rows = second.db.select().from(blogPosts).all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'Hello')
  assert.equal(rows[0].useResearch, true)
  assert.equal(second.sqlite.prepare('select count(*) c from users').get().c, 1)
  second.sqlite.close()
})

test('deleting a post cascades to its claps', () => {
  const { db, sqlite } = openDb(tmpFile())
  db.insert(blogPosts).values({ id: 'p1', userId: LOCAL_USER_ID }).run()
  db.insert(blogClaps).values({ postId: 'p1', visitorHash: 'h', count: 3 }).run()
  db.delete(blogPosts).where(eq(blogPosts.id, 'p1')).run()
  assert.equal(db.select().from(blogClaps).all().length, 0)
  sqlite.close()
})
