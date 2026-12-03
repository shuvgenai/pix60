'use client'

import { useState } from 'react'

export default function SetupPage() {
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== confirm) return setError('Passwords do not match.')
    setBusy(true)
    setError(null)
    const r = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token.trim(), password }),
    })
    setBusy(false)
    if (r.ok) {
      window.location.assign('/dashboard')
      return
    }
    const d = await r.json().catch(() => ({}))
    setError(d.error ?? 'Could not finish setup.')
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-white px-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6">
        <p className="section-label">Pix60</p>
        <h1 className="text-xl font-semibold tracking-tight mt-1">Claim this install</h1>
        <p className="text-sm text-neutral-500 mt-2">
          This server is reachable from the network and has no admin password yet. Paste the one-time setup token from
          the server log (or the file <code>data/.setup-token</code>), then choose a password.
        </p>
        <label className="block text-xs font-medium mt-4">Setup token</label>
        <input
          autoFocus
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          className="w-full h-10 mt-1 rounded-lg border border-neutral-200 px-3 text-sm font-mono outline-none focus:border-black"
        />
        <label className="block text-xs font-medium mt-3">New password (8+ characters)</label>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full h-10 mt-1 rounded-lg border border-neutral-200 px-3 text-sm outline-none focus:border-black"
        />
        <label className="block text-xs font-medium mt-3">Repeat password</label>
        <input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="w-full h-10 mt-1 rounded-lg border border-neutral-200 px-3 text-sm outline-none focus:border-black"
        />
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        <button className="btn-primary w-full mt-4" disabled={busy || !token || !password || !confirm}>Set password</button>
      </form>
    </main>
  )
}
