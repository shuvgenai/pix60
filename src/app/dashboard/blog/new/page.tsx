'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function NewBlogPage() {
  const router = useRouter()
  const [topic, setTopic] = useState('')
  const [notes, setNotes] = useState('')
  const [useResearch, setUseResearch] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const researchDriven = topic.trim() === ''

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, notes, useResearch }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error ?? 'Could not start.'); return }
      router.push(`/dashboard/blog/${data.id}`)
    } catch {
      setError('Network error. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="px-8 py-10">
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <p className="section-label mb-1">Blog</p>
          <h1 className="text-2xl font-black tracking-tight">New blog post</h1>
          <p className="text-sm text-neutral-500 mt-1">
            The AI rates your topic first. You approve it before anything is written.
          </p>
        </div>

        <div className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-5">
          <div>
            <label className="section-label block mb-2">Your topic or idea</label>
            <textarea
              value={topic}
              onChange={e => setTopic(e.target.value)}
              maxLength={300}
              rows={3}
              placeholder="e.g. Why small language models are enough for most small businesses"
              className="w-full border border-neutral-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-black"
            />
            <p className="text-xs text-neutral-400 mt-1">
              {researchDriven
                ? 'Leave empty and the AI will research your niche and suggest 3 rated topics.'
                : 'The AI will rate this exact topic and suggest 2 sharper alternatives.'}
            </p>
          </div>

          <div>
            <label className="section-label block mb-2">Extra context (optional)</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              maxLength={3000}
              rows={3}
              placeholder="Anything the post should include: your experience, a client example, a point of view, links…"
              className="w-full border border-neutral-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-black"
            />
          </div>

          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={useResearch} onChange={e => setUseResearch(e.target.checked)} className="mt-1" />
            <span>
              Use live web research
              <span className="block text-xs text-neutral-400">
                Finds current facts and sources so the post is accurate. Turn off only if you supply everything yourself.
              </span>
            </span>
          </label>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button className="btn-primary" disabled={busy || (researchDriven && !useResearch)} onClick={submit}>
            {busy ? 'Starting…' : researchDriven ? 'Find and rate topics' : 'Rate my topic'}
          </button>
        </div>
      </div>
    </div>
  )
}
