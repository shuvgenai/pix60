/**
 * Opens (and creates, migrates, seeds) the SQLite database. Pure function of a file
 * path so tests can use temp files. Imports use explicit .ts extensions so
 * `node --test` can load this module directly.
 */
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.ts'

export type Db = BetterSQLite3Database<typeof schema>

export function openDb(file: string, migrationsFolder = path.join(process.cwd(), 'drizzle-sqlite')): { db: Db; sqlite: Database.Database } {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const sqlite = new Database(file)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('busy_timeout = 5000')
  sqlite.pragma('foreign_keys = ON')
  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder })
  db.insert(schema.users)
    .values({ id: schema.LOCAL_USER_ID, email: 'local@pix60.local', name: 'Local user' })
    .onConflictDoNothing()
    .run()
  return { db, sqlite }
}
