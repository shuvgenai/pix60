/**
 * In-memory brake on password guessing: a per-key lock (growing: 1 min, 2 min, 4 min ... capped) plus a
 * global ceiling. Memory is bounded by evicting the least-recently-failing keys, never by clearing all.
 * Pure (time is passed in) so it can be tested.
 */
export interface LimiterOptions {
  windowMs: number // failures older than this are forgotten
  perKey: number // failures within the window that trigger a lock
  global: number // failures within the window (all keys) that block everyone
  maxKeys: number
  baseLockMs: number
  maxLockMs: number
}

interface KeyState {
  fails: number[]
  lockedUntil: number
  strikes: number
}

export function createLimiter(o: LimiterOptions) {
  const keys = new Map<string, KeyState>()
  let globalFails: number[] = []

  return {
    check(key: string, now = Date.now()): { ok: true } | { ok: false; retryAfterMs: number } {
      globalFails = globalFails.filter((t) => now - t <= o.windowMs)
      if (globalFails.length >= o.global) return { ok: false, retryAfterMs: Math.max(1, globalFails[0] + o.windowMs - now) }
      const s = keys.get(key)
      if (s && s.lockedUntil > now) return { ok: false, retryAfterMs: s.lockedUntil - now }
      return { ok: true }
    },

    fail(key: string, now = Date.now()): void {
      globalFails.push(now)
      const s = keys.get(key) ?? { fails: [], lockedUntil: 0, strikes: 0 }
      s.fails = s.fails.filter((t) => now - t <= o.windowMs)
      s.fails.push(now)
      if (s.fails.length >= o.perKey) {
        s.lockedUntil = now + Math.min(o.baseLockMs * 2 ** s.strikes, o.maxLockMs)
        s.strikes++
        s.fails = []
      }
      keys.delete(key) // re-insert so Map order = least recently failing first
      keys.set(key, s)
      while (keys.size > o.maxKeys) keys.delete(keys.keys().next().value as string)
    },

    size: () => keys.size,
  }
}
