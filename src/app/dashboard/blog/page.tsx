'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { suggestBrandSlug } from '@/lib/blog/slug'
import { BlogRowControls } from './BlogRowControls'

type Check = { available: boolean; error: string | null } | null
type PostRow = {
  id: string
  status: string
  title: string | null
  topicInput: string | null
  selectedTopic: { title?: string } | null
  coverImageUrl?: string | null
  views?: number
  last7?: number
}

const STATUS_LABEL: Record<string, string> = {
  researching: 'Researching…',
  rating: 'Rating…',
  awaiting_topic: 'Needs your topic approval',
  topic_approved: 'Topic approved',
  outlining: 'Planning…',
  writing: 'Writing…',
  checking: 'Checking…',
  awaiting_review: 'Draft ready to review',
  ready: 'Ready to publish',
  failed: 'Failed',
  published: 'Published',
}

export default function BlogPage() {
  const [loading, setLoading] = useState(true)
  const [savedSlug, setSavedSlug] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [check, setCheck] = useState<Check>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const reload = () => {
    fetch('/api/blog').then(r => r.json()).then(d => setPosts(d.posts ?? [])).catch(() => {})
  }

  useEffect(() => { reload() }, [])

  // Load the current slug; if none, pre-fill a suggestion from the brand name.
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const s = await fetch('/api/profile/brand-slug').then(r => r.json())
        if (cancelled) return
        if (s.slug) {
          setSavedSlug(s.slug)
          setInput(s.slug)
        } else {
          const p = await fetch('/api/profile').then(r => r.json()).catch(() => null)
          if (!cancelled && p?.brandName) setInput(suggestBrandSlug(p.brandName))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [])

  // Debounced live availability check.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    setMessage(null)
    if (!input || input === savedSlug) { setCheck(null); return }
    timer.current = setTimeout(async () => {
      try {
        const r = await fetch(`/api/profile/brand-slug?check=${encodeURIComponent(input)}`).then(x => x.json())
        setCheck({ available: !!r.available, error: r.error ?? null })
      } catch {
        setCheck({ available: false, error: 'Could not check right now.' })
      }
    }, 350)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [input, savedSlug])

  async function save() {
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/profile/brand-slug', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: input }),
      })
      const data = await res.json()
      if (!res.ok) { setMessage(data.error ?? 'Could not save.'); return }
      setSavedSlug(data.slug)
      setInput(data.slug)
      setCheck(null)
      setMessage('Saved.')
    } finally {
      setSaving(false)
    }
  }

  const canSave = !!input && input !== savedSlug && check?.available === true && !saving
  const previewSlug = savedSlug || input || 'your-brand'

  return (
    <div className="px-8 py-10">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <p className="section-label mb-1">Blog</p>
          <h1 className="text-2xl font-black tracking-tight">Your blog</h1>
          <p className="text-sm text-neutral-500 mt-1">
            Write SEO blog posts with AI and share them on a public link.
          </p>
        </div>

        {/* Blog URL */}
        <div className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-3">
          <p className="section-label">Blog URL</p>
          {loading ? (
            <p className="text-sm text-neutral-400">Loading…</p>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <span className="text-sm text-neutral-500 whitespace-nowrap">pix60.com/</span>
                <input
                  value={input}
                  onChange={e => setInput(e.target.value.toLowerCase())}
                  placeholder="your-brand"
                  maxLength={30}
                  className="flex-1 border border-neutral-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-black"
                />
                <button className="btn-primary" disabled={!canSave} onClick={save}>
                  {saving ? 'Saving…' : savedSlug ? 'Change' : 'Claim'}
                </button>
              </div>
              <p className="text-xs min-h-[1rem]">
                {message && <span className="text-neutral-600">{message}</span>}
                {!message && check && (check.available
                  ? <span className="text-green-600">Available</span>
                  : <span className="text-red-600">{check.error ?? 'Not available'}</span>)}
              </p>
              <p className="text-xs text-neutral-400">
                Posts will live at <span className="font-mono">pix60.com/{previewSlug}/post-title</span>.
                3–30 characters: lowercase letters, numbers, hyphens.
              </p>
            </>
          )}
        </div>

        {/* Posts */}
        <div className="flex items-center justify-between">
          <p className="section-label">Posts</p>
          <Link href="/dashboard/blog/new" className="btn-primary">New post</Link>
        </div>
        {posts.length === 0 ? (
          <div className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-10 text-center">
            <p className="text-sm font-semibold">No blog posts yet</p>
            <p className="text-sm text-neutral-500 mt-1">Click “New post” and type a topic. The AI rates it before writing.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {posts.map(p => (
              <div key={p.id}>
              <Link
                href={`/dashboard/blog/${p.id}`}
                className="flex items-center justify-between bg-white border border-neutral-100 rounded-2xl px-5 py-4 hover:border-black transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0 pr-4">
                  {p.coverImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.coverImageUrl} alt="" loading="lazy" className="w-16 h-[43px] object-cover rounded-md shrink-0 bg-neutral-100" />
                  ) : (
                    <span className="w-16 h-[43px] rounded-md shrink-0 bg-neutral-50 border border-neutral-100" aria-hidden="true" />
                  )}
                  <span className="text-sm font-medium truncate">
                    {p.title || p.selectedTopic?.title || p.topicInput || 'Research-driven post'}
                  </span>
                </span>
                <span className="text-xs text-neutral-400 whitespace-nowrap">
                  {p.status === 'published' && (
                    <span className="text-neutral-700 font-semibold mr-3">
                      {(p.views ?? 0).toLocaleString()} views
                      {(p.last7 ?? 0) > 0 && <span className="text-neutral-400 font-normal"> · {p.last7} this week</span>}
                    </span>
                  )}
                  {p.status === 'published' ? '● Live' : (STATUS_LABEL[p.status] ?? p.status)}
                </span>
              </Link>
              <div className="px-2 pt-1.5 pb-1">
                <BlogRowControls id={p.id} status={p.status} onDone={reload} />
              </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
