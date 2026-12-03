/**
 * One-time first-run token for hosted installs. Written to <dataDir>/.setup-token on boot while no admin
 * password exists, and printed in the server log. Whoever can read the log or the data volume owns the
 * install; a stranger who merely finds the URL cannot set the password.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const file = (dataDir: string) => path.join(dataDir, '.setup-token')

export function ensureSetupToken(dataDir: string): string {
  try {
    const existing = fs.readFileSync(file(dataDir), 'utf8').trim()
    if (existing.length >= 16) return existing
  } catch { /* create below */ }
  fs.mkdirSync(dataDir, { recursive: true })
  const token = randomBytes(18).toString('base64url')
  fs.writeFileSync(file(dataDir), token + '\n', { mode: 0o600 })
  return token
}

export function verifySetupToken(dataDir: string, provided: unknown): boolean {
  if (typeof provided !== 'string' || provided.length === 0) return false
  let expected: string
  try {
    expected = fs.readFileSync(file(dataDir), 'utf8').trim()
  } catch {
    return false
  }
  if (expected.length < 16) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(provided.trim())
  return a.length === b.length && timingSafeEqual(a, b)
}

export function clearSetupToken(dataDir: string): void {
  try { fs.rmSync(file(dataDir), { force: true }) } catch { /* nothing to clear */ }
}
