import path from 'node:path'
import { openDb, type Db } from './open.ts'

// Lazy singleton (cached on globalThis so Next HMR doesn't reopen the file).
// Lazy so `next build` importing this module never touches data/pix60.db.
const g = globalThis as unknown as { __pix60Db?: Db }

function real(): Db {
  if (!g.__pix60Db) {
    g.__pix60Db = openDb(path.join(process.cwd(), 'data', 'pix60.db')).db
  }
  return g.__pix60Db
}

export const db: Db = new Proxy({} as Db, {
  get(_t, prop) {
    const target = real() as unknown as Record<string | symbol, unknown>
    const v = target[prop]
    return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v
  },
})
