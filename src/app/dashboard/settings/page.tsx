'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, ExternalLink, Copy, Check } from 'lucide-react'

type KeyStatus = {
  name: string
  group: 'ai' | 'publishing' | 'research' | 'site'
  label: string
  kind: 'secret' | 'config'
  helpUrl?: string
  help?: string
  state: 'set' | 'unset' | 'unreadable'
  source?: 'settings' | 'env'
  masked?: string
}

const GROUPS: { id: KeyStatus['group']; title: string; blurb: string }[] = [
  { id: 'ai', title: 'AI', blurb: 'Writes your content, research and images.' },
  { id: 'publishing', title: 'Publishing', blurb: 'Instagram, LinkedIn and image hosting.' },
  { id: 'research', title: 'Research', blurb: 'Optional extra sources for topics and images.' },
  { id: 'site', title: 'Site', blurb: 'Where your public blog lives.' },
]

// Keys that have a "Test" button → provider id understood by /api/settings/keys/test
const TESTABLE: Record<string, string> = {
  ANTHROPIC_API_KEY: 'anthropic',
  OPENAI_API_KEY: 'openai',
  PERPLEXITY_API_KEY: 'perplexity',
  CLOUDINARY_API_SECRET: 'cloudinary',
}

const DOT: Record<KeyStatus['state'], string> = {
  set: 'bg-emerald-500',
  unset: 'bg-zinc-300',
  unreadable: 'bg-red-500',
}

export default function SettingsPage() {
  const [keys, setKeys] = useState<KeyStatus[]>([])
  const [origin, setOrigin] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [shown, setShown] = useState<Record<string, boolean>>({})
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/settings/keys')
      const d = await r.json()
      setKeys(d.keys)
      setOrigin(d.origin)
      setLoadError(null)
    } catch {
      setLoadError('Could not load settings.')
    }
  }, [])

  useEffect(() => { load() }, [load])

  const say = (name: string, ok: boolean, text: string) => setMsg((m) => ({ ...m, [name]: { ok, text } }))

  async function save(k: KeyStatus) {
    const value = drafts[k.name] ?? ''
    if (!value.trim()) return say(k.name, false, 'Paste a value first.')
    setBusy(k.name)
    const r = await fetch('/api/settings/keys', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: k.name, value }),
    })
    setBusy(null)
    if (!r.ok) return say(k.name, false, 'Save failed.')
    setDrafts((d) => ({ ...d, [k.name]: '' }))
    say(k.name, true, 'Saved.')
    load()
  }

  async function clear(k: KeyStatus) {
    setBusy(k.name)
    await fetch(`/api/settings/keys?name=${encodeURIComponent(k.name)}`, { method: 'DELETE' })
    setBusy(null)
    say(k.name, true, 'Cleared.')
    load()
  }

  async function test(k: KeyStatus) {
    setBusy(k.name)
    const r = await fetch('/api/settings/keys/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: TESTABLE[k.name] }),
    })
    const d = await r.json().catch(() => ({ ok: false, message: 'Test failed.' }))
    setBusy(null)
    say(k.name, !!d.ok, d.message)
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text) } catch { /* clipboard blocked */ }
    setCopied(text)
    setTimeout(() => setCopied((c) => (c === text ? null : c)), 1500)
  }

  const [pwEnabled, setPwEnabled] = useState(false)
  const [pwDraft, setPwDraft] = useState('')
  const [pwCurrent, setPwCurrent] = useState('')
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    fetch('/api/settings/password').then((r) => r.json()).then((d) => setPwEnabled(!!d.enabled)).catch(() => {})
  }, [])

  async function savePassword() {
    const r = await fetch('/api/settings/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pwDraft, current: pwCurrent }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return setPwMsg({ ok: false, text: d.error ?? 'Could not save.' })
    setPwDraft('')
    setPwCurrent('')
    setPwEnabled(true)
    setPwMsg({ ok: true, text: 'Password saved. This browser stays signed in.' })
  }

  async function removePassword() {
    const r = await fetch('/api/settings/password', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current: pwCurrent }),
    })
    if (!r.ok) {
      const d = await r.json().catch(() => ({}))
      return setPwMsg({ ok: false, text: d.error ?? 'Could not remove.' })
    }
    setPwCurrent('')
    setPwEnabled(false)
    setPwMsg({ ok: true, text: 'Password removed. Anyone who can reach this address can open Pix60.' })
  }

  const missingRequired = keys.find((k) => k.name === 'ANTHROPIC_API_KEY')?.state !== 'set'
  const redirects = [
    { label: 'Instagram', url: `${origin}/api/connect/instagram/callback` },
    { label: 'LinkedIn', url: `${origin}/api/connect/linkedin/callback` },
  ]

  return (
    <div className="max-w-3xl mx-auto px-6 py-8">
      <p className="section-label">Settings</p>
      <h1 className="text-2xl font-semibold tracking-tight mt-1">API keys</h1>
      <p className="text-sm text-zinc-500 mt-1">
        Paste your keys here. They are stored encrypted on this computer and never shown in full again.
        There is no .env file to edit.
      </p>

      {loadError && <p className="text-sm text-red-600 mt-4">{loadError}</p>}
      {!loadError && keys.length > 0 && missingRequired && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Add your Anthropic key first. Pix60 cannot write content without it.
        </div>
      )}

      {GROUPS.map((g) => (
        <section key={g.id} className="mt-8">
          <h2 className="text-sm font-semibold">{g.title}</h2>
          <p className="text-xs text-zinc-400 mb-3">{g.blurb}</p>
          <div className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] divide-y divide-neutral-100">
            {keys.filter((k) => k.group === g.id).map((k) => {
              const secret = k.kind === 'secret'
              const m = msg[k.name]
              return (
                <div key={k.name} className="p-4">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${DOT[k.state]}`} />
                    <span className="text-sm font-medium">{k.label}</span>
                    <code className="text-[10px] text-zinc-400">{k.name}</code>
                    {k.helpUrl && (
                      <a href={k.helpUrl} target="_blank" rel="noreferrer" className="ml-auto text-[11px] text-zinc-500 hover:text-black inline-flex items-center gap-1">
                        Get a key <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                  {k.help && <p className="text-xs text-zinc-400 mt-1">{k.help}</p>}
                  <p className="text-xs mt-1 text-zinc-500">
                    {k.state === 'set' && <>Current: <span className="font-mono">{k.masked}</span>{k.source === 'env' && ' (from environment)'}</>}
                    {k.state === 'unset' && 'Not set'}
                    {k.state === 'unreadable' && <span className="text-red-600">Saved value can no longer be read. Please enter it again.</span>}
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    <div className="relative flex-1">
                      <input
                        type={secret && !shown[k.name] ? 'password' : 'text'}
                        autoComplete="off"
                        spellCheck={false}
                        value={drafts[k.name] ?? ''}
                        onChange={(e) => setDrafts((d) => ({ ...d, [k.name]: e.target.value }))}
                        placeholder={k.state === 'set' ? 'Paste a new value to replace' : 'Paste value'}
                        className="w-full h-9 rounded-lg border border-neutral-200 px-3 pr-9 text-sm font-mono outline-none focus:border-black"
                      />
                      {secret && (
                        <button type="button" onClick={() => setShown((s) => ({ ...s, [k.name]: !s[k.name] }))}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-black" aria-label="Show or hide">
                          {shown[k.name] ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      )}
                    </div>
                    <button className="btn-primary" disabled={busy === k.name} onClick={() => save(k)}>Save</button>
                    {TESTABLE[k.name] && <button className="btn-ghost" disabled={busy === k.name} onClick={() => test(k)}>Test</button>}
                    {k.state !== 'unset' && k.source !== 'env' && <button className="btn-ghost" disabled={busy === k.name} onClick={() => clear(k)}>Clear</button>}
                  </div>
                  {m && <p className={`text-xs mt-2 ${m.ok ? 'text-emerald-600' : 'text-red-600'}`}>{m.text}</p>}
                </div>
              )
            })}
          </div>

          {g.id === 'publishing' && origin && (
            <div className="mt-3 rounded-xl border border-neutral-100 bg-zinc-50 p-4">
              <p className="text-xs font-medium">Redirect URIs to paste into your Meta / LinkedIn app</p>
              {redirects.map((r) => (
                <div key={r.label} className="flex items-center gap-2 mt-2">
                  <span className="text-xs text-zinc-500 w-16">{r.label}</span>
                  <code className="flex-1 text-xs font-mono truncate">{r.url}</code>
                  <button className="text-zinc-400 hover:text-black" onClick={() => copy(r.url)} aria-label={`Copy ${r.label} URL`}>
                    {copied === r.url ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}

      <section className="mt-8">
        <h2 className="text-sm font-semibold">Admin password</h2>
        <p className="text-xs text-zinc-400 mb-3">
          Not needed when Pix60 only runs on your own computer. Set one if you host it on a server.
        </p>
        <div className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-4">
          <p className="text-xs text-zinc-500">{pwEnabled ? 'A password is required to open Pix60.' : 'No password set.'}</p>
          {pwEnabled && (
            <input
              type="password"
              autoComplete="current-password"
              value={pwCurrent}
              onChange={(e) => setPwCurrent(e.target.value)}
              placeholder="Current password (needed to change or remove)"
              className="w-full h-9 mt-2 rounded-lg border border-neutral-200 px-3 text-sm outline-none focus:border-black"
            />
          )}
          <div className="flex items-center gap-2 mt-2">
            <input
              type="password"
              autoComplete="new-password"
              value={pwDraft}
              onChange={(e) => setPwDraft(e.target.value)}
              placeholder="New password (8+ characters)"
              className="flex-1 h-9 rounded-lg border border-neutral-200 px-3 text-sm outline-none focus:border-black"
            />
            <button className="btn-primary" onClick={savePassword}>{pwEnabled ? 'Change' : 'Set password'}</button>
            {pwEnabled && <button className="btn-ghost" onClick={removePassword}>Remove</button>}
            {pwEnabled && (
              <button
                className="btn-ghost"
                onClick={async () => { await fetch('/api/auth/logout', { method: 'POST' }); window.location.assign('/login') }}
              >
                Sign out
              </button>
            )}
          </div>
          {pwMsg && <p className={`text-xs mt-2 ${pwMsg.ok ? 'text-emerald-600' : 'text-red-600'}`}>{pwMsg.text}</p>}
        </div>
      </section>
    </div>
  )
}
