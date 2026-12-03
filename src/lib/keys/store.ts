/**
 * Synchronous encrypted key store over app_settings. Factory form so tests can inject
 * a temp DB / data dir; the real instance is wired in ./index.ts.
 *
 * Resolution order for getKey: stored value → process.env (dev convenience, ONLY here).
 * A stored value that cannot be decrypted (.secret changed) reads as undefined and is
 * reported as 'unreadable' — it never throws and never falls back to env.
 */
import { eq } from 'drizzle-orm'
import type { Db } from '../db/open.ts'
import { appSettings } from '../db/schema.ts'
import { KEY_CATALOG, GROUP_LABEL, findKeyDef, type KeyDef, type KeyGroup } from './catalog.ts'
import { KeyUnreadableError, type Crypto } from './crypto.ts'

export type KeyState = 'set' | 'unset' | 'unreadable'

export interface KeyStatus {
  name: string
  group: KeyGroup
  label: string
  kind: 'secret' | 'config'
  helpUrl?: string
  help?: string
  state: KeyState
  source?: 'settings' | 'env'
  /** Masked for secrets, full value for config. Never the raw secret. */
  masked?: string
}

/** First 3 + … + last 4; values shorter than 12 chars are fully hidden. */
export function maskKey(value: string): string {
  if (value.length < 12) return '••••'
  return `${value.slice(0, 3)}…${value.slice(-4)}`
}

export function createKeyStore(deps: { db: Db; crypto: Crypto; env: Record<string, string | undefined> }) {
  const { db, crypto, env } = deps

  function def(name: string): KeyDef {
    const d = findKeyDef(name)
    if (!d) throw new Error(`Unknown key: ${name}`)
    return d
  }

  function read(name: string): { state: 'set'; value: string; source: 'settings' | 'env' } | { state: 'unset' } | { state: 'unreadable' } {
    const row = db.select().from(appSettings).where(eq(appSettings.key, name)).get()
    if (row) {
      try {
        return { state: 'set', value: crypto.decrypt(row.value), source: 'settings' }
      } catch (err) {
        if (err instanceof KeyUnreadableError) return { state: 'unreadable' }
        throw err
      }
    }
    const fromEnv = env[name]?.trim()
    return fromEnv ? { state: 'set', value: fromEnv, source: 'env' } : { state: 'unset' }
  }

  function clearKey(name: string): void {
    def(name)
    db.delete(appSettings).where(eq(appSettings.key, name)).run()
  }

  return {
    getKey(name: string): string | undefined {
      def(name)
      const r = read(name)
      return r.state === 'set' ? r.value : undefined
    },

    requireKey(name: string): string {
      const d = def(name)
      const v = this.getKey(name)
      if (!v) throw new Error(`Set ${name} in Settings → ${GROUP_LABEL[d.group]}`)
      return v
    },

    setKey(name: string, value: string): void {
      def(name)
      const clean = value.trim()
      if (!clean) return clearKey(name)
      const enc = crypto.encrypt(clean)
      db.insert(appSettings)
        .values({ key: name, value: enc })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: enc, updatedAt: new Date() } })
        .run()
    },

    clearKey,

    listKeyStatus(): KeyStatus[] {
      return KEY_CATALOG.map((d) => {
        const base = { name: d.name, group: d.group, label: d.label, kind: d.kind, helpUrl: d.helpUrl, help: d.help }
        const r = read(d.name)
        if (r.state === 'set') {
          return { ...base, state: 'set' as const, source: r.source, masked: d.kind === 'config' ? r.value : maskKey(r.value) }
        }
        return { ...base, state: r.state }
      })
    },
  }
}
