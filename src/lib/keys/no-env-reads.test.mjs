import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEY_CATALOG } from './catalog.ts'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ALLOWED = new Set([path.join('lib', 'keys', 'store.ts')])
const EXTRA_BANNED = ['AUTH_SECRET', 'NEXTAUTH_URL', 'TOKEN_ENCRYPTION_KEY', 'DATABASE_URL', 'INSTAGRAM_REDIRECT_URI', 'LINKEDIN_REDIRECT_URI']

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}

test('no catalog key (or retired env var) is read from process.env outside the key store', () => {
  const names = [...KEY_CATALOG.map((k) => k.name), ...EXTRA_BANNED]
  const offenders = []
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file)
    if (ALLOWED.has(rel)) continue
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (line.trim().startsWith('//') || line.trim().startsWith('*')) return // comments
      for (const n of names) {
        if (line.includes(`process.env.${n}`) || line.includes(`process.env['${n}']`)) offenders.push(`${rel}:${i + 1} ${n}`)
      }
    })
  }
  assert.deepEqual(offenders, [])
})
