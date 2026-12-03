'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import type { BlogResearch, OutlinePlan } from '@/lib/blog/pipeline'
import { runChecks } from '@/lib/blog/checks'
import { renderMarkdown } from '@/lib/blog/markdown'

interface Post {
  id: string
  status: string
  title: string | null
  slug: string | null
  metaDescription: string | null
  keyword: string | null
  bodyMd: string | null
  coverImageUrl: string | null
  coverAlt: string | null
  outline: OutlinePlan | null
  research: BlogResearch | null
}

const PROSE_CSS = `
.blog-prose { font-size: 15px; line-height: 1.75; color: #262626; }
.blog-prose h2 { font-size: 22px; font-weight: 800; margin: 1.6em 0 .5em; }
.blog-prose h3 { font-size: 17px; font-weight: 700; margin: 1.3em 0 .4em; }
.blog-prose p { margin: 0 0 1em; }
.blog-prose ul, .blog-prose ol { margin: 0 0 1em 1.3em; }
.blog-prose ul { list-style: disc; } .blog-prose ol { list-style: decimal; }
.blog-prose a { text-decoration: underline; }
.blog-prose blockquote { border-left: 3px solid #000; padding-left: 1em; margin: 1em 0; color: #525252; }
.blog-prose table { border-collapse: collapse; margin: 1em 0; font-size: 14px; width: 100%; }
.blog-prose th, .blog-prose td { border: 1px solid #e5e5e5; padding: 6px 10px; text-align: left; }
.blog-prose img { max-width: 100%; border-radius: 12px; }
.blog-prose .image-slot { border: 1px dashed #a3a3a3; border-radius: 12px; padding: 18px; margin: 1em 0; color: #737373; font-size: 13px; text-align: center; }
`

const SLOT_RE = /\[image:\s*([^\]]*)\]/gi
const cleanAlt = (s: string) => s.replace(/[[\]()*\n]/g, ' ').replace(/\s+/g, ' ').trim()

async function uploadImage(file: File): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/api/upload-image', { method: 'POST', body: fd })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.url) throw new Error(data.error ?? 'Upload failed')
  return data.url as string
}

export default function BlogEditPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [post, setPost] = useState<Post | null>(null)
  const [missing, setMissing] = useState(false)

  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [meta, setMeta] = useState('')
  const [keyword, setKeyword] = useState('')
  const [body, setBody] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [coverAlt, setCoverAlt] = useState('')

  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [generating, setGenerating] = useState(false)
  // The cover as last known to be saved on the server. Save only sends the cover when the user
  // changed it, so an image that finished generating in the background is never wiped by a stale form.
  const savedCover = useRef('')
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const insertInput = useRef<HTMLInputElement>(null)
  const slotInput = useRef<HTMLInputElement>(null)
  const slotIndex = useRef(0)

  const load = useCallback(async () => {
    const res = await fetch(`/api/blog/${id}`)
    if (res.status === 404) { setMissing(true); return }
    const { post: p } = (await res.json()) as { post: Post }
    setPost(p)
    setTitle(p.title ?? ''); setSlug(p.slug ?? ''); setMeta(p.metaDescription ?? '')
    setKeyword(p.keyword ?? ''); setBody(p.bodyMd ?? '')
    setCoverUrl(p.coverImageUrl ?? ''); setCoverAlt(p.coverAlt ?? '')
    savedCover.current = p.coverImageUrl ?? ''
  }, [id])

  useEffect(() => { load() }, [load])

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const edit = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setDirty(true); setMessage(null) }

  // Live SEO checks: same pure function the server uses.
  const report = useMemo(() => {
    if (!post) return null
    return runChecks({
      title, metaDescription: meta, slug, keyword, bodyMd: body, coverAlt,
      targetWords: post.outline?.targetWords ?? null,
      research: post.research,
    })
  }, [post, title, meta, slug, keyword, body, coverAlt])

  const slots = useMemo(() => [...body.matchAll(SLOT_RE)].map(m => m[1].trim()), [body])
  const html = useMemo(() => renderMarkdown(body), [body])

  async function save(): Promise<boolean> {
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/blog/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          edits: {
            title, slug, metaDescription: meta, keyword, bodyMd: body, coverAlt,
            ...(coverUrl !== savedCover.current ? { coverImageUrl: coverUrl } : {}),
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setMessage({ kind: 'err', text: data.error ?? 'Could not save.' }); return false }
      savedCover.current = coverUrl
      setDirty(false)
      setMessage({ kind: 'ok', text: 'Saved.' })
      return true
    } finally {
      setSaving(false)
    }
  }

  async function markReady() {
    if (dirty && !(await save())) return
    setSaving(true)
    try {
      const res = await fetch(`/api/blog/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ready' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const list = Array.isArray(data.errors) && data.errors.length ? ` Fix: ${data.errors.join('; ')}.` : ''
        setMessage({ kind: 'err', text: `Not ready yet.${list}` })
        return
      }
      router.push(`/dashboard/blog/${id}`)
    } finally {
      setSaving(false)
    }
  }

  async function onCover(file: File | undefined) {
    if (!file) return
    setUploading(true); setMessage(null)
    try {
      setCoverUrl(await uploadImage(file)); setDirty(true)
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'Upload failed' })
    } finally { setUploading(false) }
  }

  async function onGenerateCover() {
    if (dirty && !window.confirm('You have unsaved edits. The new image is saved straight away; unsaved text edits stay unsaved. Continue?')) return
    setGenerating(true); setMessage(null)
    try {
      const res = await fetch(`/api/blog/${id}/cover`, { method: 'POST' })
      const data = (await res.json().catch(() => ({}))) as { coverImageUrl?: string; coverAlt?: string; error?: string }
      if (!res.ok || !data.coverImageUrl) throw new Error(data.error ?? 'Image generation failed')
      setCoverUrl(data.coverImageUrl)
      savedCover.current = data.coverImageUrl // the server already saved it
      if (data.coverAlt && !coverAlt) setCoverAlt(data.coverAlt)
      setMessage({ kind: 'ok', text: 'New title image generated and saved.' })
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'Image generation failed' })
    } finally { setGenerating(false) }
  }

  async function onInsert(file: File | undefined) {
    if (!file) return
    setUploading(true); setMessage(null)
    try {
      const url = await uploadImage(file)
      const alt = cleanAlt(file.name.replace(/\.[^.]+$/, '')) || 'image'
      const md = `\n\n![${alt}](${url})\n\n`
      const el = bodyRef.current
      const pos = el ? el.selectionStart : body.length
      setBody(b => b.slice(0, pos) + md + b.slice(pos)); setDirty(true)
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'Upload failed' })
    } finally { setUploading(false) }
  }

  async function onSlot(file: File | undefined) {
    if (!file) return
    setUploading(true); setMessage(null)
    try {
      const url = await uploadImage(file)
      let n = -1
      setBody(b => b.replace(SLOT_RE, (full, desc: string) => {
        n++
        return n === slotIndex.current ? `![${cleanAlt(desc) || 'image'}](${url})` : full
      }))
      setDirty(true)
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'Upload failed' })
    } finally { setUploading(false) }
  }

  if (missing) return <div className="px-8 py-10 text-sm">Post not found. <Link href="/dashboard/blog" className="underline">Back to Blog</Link></div>
  if (!post) return <div className="px-8 py-10 text-sm text-neutral-400">Loading…</div>
  if (!['awaiting_review', 'ready', 'published'].includes(post.status)) {
    return <div className="px-8 py-10 text-sm">This post can’t be edited yet. <Link href={`/dashboard/blog/${id}`} className="underline">Back to the post</Link></div>
  }

  const input = 'w-full border border-neutral-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-black'
  const card = 'bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5'
  const failed = report ? report.checks.filter(c => !c.pass) : []

  return (
    <div className="px-6 py-8">
      <style>{PROSE_CSS}</style>
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <Link href={`/dashboard/blog/${id}`} className="text-xs text-neutral-400 hover:text-black">← Back to draft</Link>
            <h1 className="text-2xl font-black tracking-tight">Edit post</h1>
          </div>
          <div className="flex items-center gap-3">
            {message && <span className={`text-sm ${message.kind === 'ok' ? 'text-green-600' : 'text-red-600'}`}>{message.text}</span>}
            {dirty && !message && <span className="text-xs text-amber-600">Unsaved changes</span>}
            <button className="btn-ghost" disabled={saving || !dirty} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
            <button className="btn-primary" disabled={saving || uploading} onClick={markReady}>Save and mark ready</button>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-5 items-start">
          {/* ── left: fields ─────────────────────────────── */}
          <div className="space-y-5">
            <div className={`${card} space-y-4`}>
              <div>
                <label className="section-label block mb-1">Title</label>
                <input className={input} value={title} maxLength={140} onChange={e => edit(setTitle)(e.target.value)} />
                <p className="text-[11px] text-neutral-400 mt-1">{title.length} characters (aim 50 to 65)</p>
                {post.outline && post.outline.titles.length > 1 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {post.outline.titles.map((t, i) => (
                      <button key={i} type="button" onClick={() => edit(setTitle)(t.title)}
                        className="text-[11px] border border-neutral-200 rounded-full px-2.5 py-1 hover:border-black text-left">
                        {t.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="section-label block mb-1">URL slug</label>
                <input className={`${input} font-mono`} value={slug} maxLength={80} onChange={e => edit(setSlug)(e.target.value)} />
              </div>
              <div>
                <label className="section-label block mb-1">Meta description</label>
                <textarea className={input} rows={2} value={meta} maxLength={300} onChange={e => edit(setMeta)(e.target.value)} />
                <p className="text-[11px] text-neutral-400 mt-1">{meta.length} characters (aim 120 to 165)</p>
              </div>
              <div>
                <label className="section-label block mb-1">Main keyword</label>
                <input className={input} value={keyword} maxLength={80} onChange={e => edit(setKeyword)(e.target.value)} />
              </div>
            </div>

            <div className={`${card} space-y-3`}>
              <p className="section-label">Cover image</p>
              {coverUrl && <img src={coverUrl} alt={coverAlt} className="w-full max-h-56 object-cover rounded-xl" />}
              <div className="flex gap-2">
                <button className="btn-ghost" disabled={uploading} onClick={() => coverInput.current?.click()}>
                  {uploading ? 'Uploading…' : coverUrl ? 'Replace image' : 'Upload cover image'}
                </button>
                <button className="btn-ghost" disabled={generating || uploading} onClick={onGenerateCover}>
                  {generating ? 'Generating…' : coverUrl ? 'Regenerate image' : 'Generate image'}
                </button>
                {coverUrl && <button className="btn-ghost" onClick={() => { setCoverUrl(''); setDirty(true) }}>Remove</button>}
              </div>
              <input ref={coverInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={e => { onCover(e.target.files?.[0]); e.target.value = '' }} />
              <div>
                <label className="text-xs text-neutral-500 block mb-1">Alt text (describe the image)</label>
                <input className={input} value={coverAlt} maxLength={200} onChange={e => edit(setCoverAlt)(e.target.value)} />
              </div>
            </div>

            <div className={`${card} space-y-3`}>
              <div className="flex items-center justify-between">
                <label className="section-label">Post body (Markdown)</label>
                <button className="btn-ghost" disabled={uploading} onClick={() => insertInput.current?.click()}>Insert image at cursor</button>
              </div>
              <input ref={insertInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={e => { onInsert(e.target.files?.[0]); e.target.value = '' }} />
              <textarea ref={bodyRef} className={`${input} font-mono text-[13px] leading-relaxed`} rows={26}
                value={body} onChange={e => edit(setBody)(e.target.value)} />
              <p className="text-[11px] text-neutral-400">
                Use ## for sections, ### for sub-points, **bold**, *italic*, [text](https://link), - for lists.
              </p>
            </div>

            {slots.length > 0 && (
              <div className={`${card} space-y-2`}>
                <p className="section-label">Image slots to fill ({slots.length})</p>
                <input ref={slotInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                  onChange={e => { onSlot(e.target.files?.[0]); e.target.value = '' }} />
                {slots.map((s, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-neutral-600 truncate">{s || 'Image'}</span>
                    <button className="btn-ghost shrink-0" disabled={uploading}
                      onClick={() => { slotIndex.current = i; slotInput.current?.click() }}>
                      Upload
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── right: checks + preview ──────────────────── */}
          <div className="space-y-5 lg:sticky lg:top-4">
            {report && (
              <div className={`${card} space-y-2`}>
                <div className="flex items-center justify-between">
                  <p className="section-label">Live SEO checks</p>
                  <p className="text-xs">
                    {report.errors > 0
                      ? <span className="text-red-600 font-semibold">{report.errors} must fix</span>
                      : <span className="text-green-600 font-semibold">No blocking issues</span>}
                    <span className="text-neutral-400"> · {report.warns} to review · {report.wordCount} words</span>
                  </p>
                </div>
                {failed.length === 0 && <p className="text-sm text-green-700">All checks passed.</p>}
                <ul className="space-y-1">
                  {failed.map(c => (
                    <li key={c.id} className="text-[13px] flex gap-2">
                      <span className={c.severity === 'error' ? 'text-red-600' : 'text-amber-600'}>{c.severity === 'error' ? '✕' : '!'}</span>
                      <span>{c.label}{c.detail && <span className="text-neutral-400"> — {c.detail}</span>}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className={`${card} max-h-[70vh] overflow-y-auto`}>
              <p className="section-label mb-3">Preview</p>
              {coverUrl && <img src={coverUrl} alt={coverAlt} className="w-full rounded-xl mb-5" />}
              <h2 className="text-2xl font-black tracking-tight leading-tight mb-5">{title}</h2>
              <div className="blog-prose" dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
