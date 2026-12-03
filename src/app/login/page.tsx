'use client'

import { useState } from 'react'

export default function LoginPage() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    setBusy(false)
    if (r.ok) {
      // Only ever go to a path on this same site (blocks //host and /\host tricks).
      let target = '/dashboard'
      try {
        const next = new URLSearchParams(window.location.search).get('next') ?? ''
        const u = new URL(next, window.location.origin)
        if (u.origin === window.location.origin) target = u.pathname + u.search
      } catch { /* keep default */ }
      window.location.assign(target)
      return
    }
    const d = await r.json().catch(() => ({}))
    setError(d.error ?? 'Could not sign in.')
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-white px-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6">
        <p className="section-label">Pix60</p>
        <h1 className="text-xl font-semibold tracking-tight mt-1">Enter your password</h1>
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full h-10 mt-4 rounded-lg border border-neutral-200 px-3 text-sm outline-none focus:border-black"
        />
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        <button className="btn-primary w-full mt-4" disabled={busy || !password}>Sign in</button>
      </form>
    </main>
  )
}
