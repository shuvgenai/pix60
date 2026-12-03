'use client'

import { useState } from 'react'

interface Props {
  id: string
  status: string
  onDone: () => void
}

/** Unpublish / retry / delete for one blog post (uses /api/admin/blog/[id]). */
export function BlogRowControls({ id, status, onDone }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function call(label: string, init: RequestInit) {
    setBusy(label)
    setError(null)
    try {
      const res = await fetch(`/api/admin/blog/${id}`, init)
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) setError(data.error ?? 'Failed')
      else onDone()
    } catch {
      setError('Network error')
    } finally {
      setBusy(null)
    }
  }

  const post = (action: string) => () =>
    call(action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })

  const del = () => {
    if (!window.confirm('Delete this post permanently? Its view stats are deleted too. This cannot be undone.')) return
    void call('delete', { method: 'DELETE' })
  }

  const btn = 'text-[11px] font-semibold border border-neutral-200 rounded-md px-2 py-1 hover:border-neutral-400 disabled:opacity-40'

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {status === 'published' && (
        <button className={btn} disabled={!!busy} onClick={post('unpublish')}>
          {busy === 'unpublish' ? '…' : 'Unpublish'}
        </button>
      )}
      {status === 'failed' && (
        <button className={btn} disabled={!!busy} onClick={post('retry')}>
          {busy === 'retry' ? '…' : 'Retry'}
        </button>
      )}
      <button className={`${btn} text-red-600 hover:border-red-300`} disabled={!!busy} onClick={del}>
        {busy === 'delete' ? '…' : 'Delete'}
      </button>
      {error && <span className="text-[11px] text-red-600 w-full">{error}</span>}
    </div>
  )
}
