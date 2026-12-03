/**
 * AES-256-GCM encryption for stored keys and OAuth tokens. The 32-byte key lives in
 * <dataDir>/.secret, auto-created on first use (so there is no env var to set).
 * Blob format: base64(iv):base64(authTag):base64(ciphertext).
 */
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export class KeyUnreadableError extends Error {
  constructor(message = 'Stored value cannot be decrypted with the current .secret') {
    super(message)
    this.name = 'KeyUnreadableError'
  }
}

export interface Crypto {
  encrypt(plain: string): string
  /** Throws KeyUnreadableError when the blob is malformed or was encrypted with a different .secret. */
  decrypt(blob: string): string
  /** Stable per-install secret for salts/HMACs (base64). */
  appSecret(): string
}

const ALGO = 'aes-256-gcm'
const TAG_LENGTH = 16

export function createCrypto(dataDir: string): Crypto {
  const file = path.join(dataDir, '.secret')
  let cached: Buffer | null = null

  function secret(): Buffer {
    if (cached) return cached
    fs.mkdirSync(dataDir, { recursive: true })
    if (!fs.existsSync(file)) {
      try {
        fs.writeFileSync(file, randomBytes(32).toString('base64'), { flag: 'wx', mode: 0o600 })
      } catch {
        // another process created it first — read theirs
      }
    }
    let buf = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64')
    if (buf.length !== 32) {
      // Truncated or hand-edited. Keep it for inspection and start a fresh key: stored API keys then
      // read as "unreadable" (re-enter them in Settings) instead of the whole app failing with 500s.
      fs.renameSync(file, `${file}.bad-${Date.now()}`)
      const fresh = randomBytes(32)
      fs.writeFileSync(file, fresh.toString('base64'), { flag: 'wx', mode: 0o600 })
      console.warn('[Pix60] data/.secret was invalid; created a new one. Re-enter your API keys in Settings.')
      buf = fresh
    }
    cached = buf
    return buf
  }

  return {
    encrypt(plain) {
      const iv = randomBytes(12)
      const cipher = createCipheriv(ALGO, secret(), iv, { authTagLength: TAG_LENGTH })
      const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join(':')
    },
    decrypt(blob) {
      try {
        const [ivB64, tagB64, dataB64] = blob.split(':')
        const tag = Buffer.from(tagB64, 'base64')
        if (tag.length !== TAG_LENGTH) throw new KeyUnreadableError()
        const decipher = createDecipheriv(ALGO, secret(), Buffer.from(ivB64, 'base64'), { authTagLength: TAG_LENGTH })
        decipher.setAuthTag(tag)
        return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8')
      } catch (err) {
        if (err instanceof KeyUnreadableError) throw err
        throw new KeyUnreadableError()
      }
    },
    appSecret() {
      return secret().toString('base64')
    },
  }
}
