/** Where the optional admin password hash lives (app_settings). Unset = no login required. */
import { eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { appSettings } from '../db/schema.ts'
import { appSecret } from '../keys/index.ts'
import { createSession } from './session.ts'

const KEY = 'ADMIN_PASSWORD_HASH'

export function getPasswordHash(): string | null {
  return db.select().from(appSettings).where(eq(appSettings.key, KEY)).get()?.value ?? null
}

export function setPasswordHash(hash: string | null): void {
  if (hash === null) {
    db.delete(appSettings).where(eq(appSettings.key, KEY)).run()
    return
  }
  db.insert(appSettings)
    .values({ key: KEY, value: hash })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: hash, updatedAt: new Date() } })
    .run()
}

export const session = () => createSession(appSecret(), getPasswordHash() ?? '')
