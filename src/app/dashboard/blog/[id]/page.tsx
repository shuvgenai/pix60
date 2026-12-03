'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import type { TopicCandidate, BlogResearch, OutlinePlan } from '@/lib/blog/pipeline'
import type { PostReport } from '@/lib/blog/checks'
import type { PostStats } from '@/lib/blog/analytics'
import { renderMarkdown } from '@/lib/blog/markdown'

interface Post {
  id: string
  status: string
  error: string | null
  topicInput: string | null
  research: BlogResearch | null
  candidates: TopicCandidate[] | null
  selectedTopic: TopicCandidate | null
  outline: OutlinePlan | null
  seoReport: PostReport | null
  title: string | null
  slug: string | null
  metaDescription: string | null
  keyword: string | null
  bodyMd: string | null
}

const WORKING = ['researching', 'rating', 'outlining', 'writing', 'checking']

const LABELS: Record<keyof TopicCandidate['breakdown'], { name: string; max: number }> = {
  demand: { name: 'Search demand (estimate)', max: 25 },
  gap: { name: 'Competition gap', max: 20 },
  intent: { name: 'Intent fit', max: 15 },
  brand: { name: 'Brand & audience fit', max: 20 },
  fresh: { name: 'Freshness / evergreen', max: 10 },
  sources: { name: 'Source support', max: 10 },
}

const VERDICT = {
  strong: { text: 'Strong', cls: 'bg-green-50 text-green-700 border-green-200' },
  improve: { text: 'Worth improving', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  weak: { text: 'Weak', cls: 'bg-red-50 text-red-700 border-red-200' },
} as const

const STAGES = [
  { key: 'researching', label: 'Researching your topic' },
  { key: 'rating', label: 'Rating topics' },
  { key: 'outlining', label: 'Planning the outline and titles' },
  { key: 'writing', label: 'Writing the post' },
  { key: 'checking', label: 'Running SEO and quality checks' },
]

const PROSE_CSS = `
.blog-prose { font-size: 15px; line-height: 1.75; color: #262626; }
.blog-prose h2 { font-size: 22px; font-weight: 800; margin: 1.8em 0 .5em; letter-spacing: -0.01em; }
.blog-prose h3 { font-size: 17px; font-weight: 700; margin: 1.4em 0 .4em; }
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

export default function BlogPostPage() {
  const { id } = useParams<{ id: string }>()
  const [post, setPost] = useState<Post | null>(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmWeak, setConfirmWeak] = useState<Record<number, boolean>>({})
  const [editTopic, setEditTopic] = useState('')
  const editInit = useRef(false)
  const [publicUrl, setPublicUrl] = useState<string | null>(null)
  const [brandSlug, setBrandSlug] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/blog/${id}`)
    if (res.status === 404) { setMissing(true); return }
    const data = await res.json()
    setPost(data.post)
    setPublicUrl(data.publicUrl ?? null)
    setBrandSlug(data.brandSlug ?? null)
    if (!editInit.current && data.post) {
      editInit.current = true
      setEditTopic(data.post.topicInput ?? '')
    }
  }, [id])

  useEffect(() => { load() }, [load])

  // View statistics for live posts.
  const [stats, setStats] = useState<PostStats | null>(null)
  useEffect(() => {
    if (post?.status !== 'published') { setStats(null); return }
    fetch(`/api/blog/${id}/stats`).then(r => (r.ok ? r.json() : null)).then(d => setStats(d?.stats ?? null)).catch(() => {})
  }, [id, post?.status])

  // Poll while the AI is working.
  useEffect(() => {
    if (!post || !WORKING.includes(post.status)) return
    const t = setInterval(load, 2500)
    return () => clearInterval(t)
  }, [post, load])

  async function act(body: Record<string, unknown>) {
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/blog/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const friendly: Record<string, string> = {
          WEAK_NEEDS_CONFIRM: 'Tick "write anyway" to approve a weak topic.',
          NO_BRAND_SLUG: 'Claim your Blog URL first (Blog page, "Blog URL" box), then publish.',
          BLOCKING_ERRORS: 'This post still has must-fix SEO checks. Open the editor to fix them.',
          BAD_STATE: 'This post is not in a state that allows that.',
        }
        setMessage(friendly[data.error as string] ?? (data.error ?? 'Something went wrong.'))
        return
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(label)
      setTimeout(() => setCopied(c => (c === label ? null : c)), 2000)
    } catch {
      setMessage('Could not copy automatically. Select the text and copy it.')
    }
  }

  if (missing) return <div className="px-8 py-10 text-sm">Post not found. <Link href="/dashboard/blog" className="underline">Back to Blog</Link></div>
  if (!post) return <div className="px-8 py-10 text-sm text-neutral-400">Loading…</div>

  const working = WORKING.includes(post.status)
  const review = ['awaiting_review', 'ready', 'published'].includes(post.status) && !!post.bodyMd
  const linkedinText = publicUrl
    ? `${post.title ?? ''}\n\n${post.metaDescription ?? ''}\n\nRead the full article: ${publicUrl}?utm_source=linkedin`
    : ''
  const report = post.seoReport
  const failedChecks = report ? report.checks.filter(c => !c.pass) : []
  const passedChecks = report ? report.checks.filter(c => c.pass) : []

  return (
    <div className="px-8 py-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <Link href="/dashboard/blog" className="text-xs text-neutral-400 hover:text-black">← Blog</Link>
          <h1 className="text-2xl font-black tracking-tight mt-1">{review ? 'Blog draft' : 'Topic rating'}</h1>
          {post.topicInput && <p className="text-sm text-neutral-500 mt-1">Your topic: “{post.topicInput}”</p>}
        </div>

        {working && (
          <div className="bg-white border border-neutral-100 rounded-2xl p-6 space-y-2">
            {STAGES.map(s => (
              <p key={s.key} className={`text-sm ${post.status === s.key ? 'font-semibold' : 'text-neutral-400'}`}>
                {post.status === s.key ? '● ' : '○ '}{s.label}…
              </p>
            ))}
            <p className="text-xs text-neutral-400">This usually takes under a minute.</p>
          </div>
        )}

        {post.status === 'failed' && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-sm text-red-700">
            Something failed: {post.error ?? 'unknown error'}
          </div>
        )}

        {post.research && !post.research.live && !working && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-800">
            No live research was available (no Perplexity key, or the call failed). Ratings are based on the AI’s knowledge only and Source support is scored low.
          </div>
        )}

        {review && (
          <>
            <style>{PROSE_CSS}</style>

            <div className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-3">
              <p className="section-label">Draft ready for review</p>
              <h2 className="text-xl font-black leading-snug">{post.title}</h2>
              <p className="text-sm text-neutral-600">{post.metaDescription}</p>
              <p className="text-xs text-neutral-400">
                Keyword: <span className="font-mono">{post.keyword}</span> · URL slug: <span className="font-mono">{post.slug}</span>
                {report && <> · {report.wordCount} words</>}
              </p>
              {post.outline && post.outline.titles.length > 1 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-neutral-500">Other title options</summary>
                  <ul className="mt-2 space-y-1 list-disc pl-5 text-neutral-700">
                    {post.outline.titles.slice(1).map((t, i) => <li key={i}>{t.title} <span className="text-xs text-neutral-400">({t.formula})</span></li>)}
                  </ul>
                  <p className="text-xs text-neutral-400 mt-2">Switching titles will be available in the editor.</p>
                </details>
              )}
              {post.status === 'ready' && (
                <p className="text-sm font-semibold text-green-700">✓ Marked ready. Publish it to get a public link.</p>
              )}
              {post.status === 'published' && (
                <div className="rounded-xl bg-green-50 border border-green-200 p-4 space-y-3">
                  <p className="text-sm font-semibold text-green-800">● Live on the web</p>
                  {publicUrl && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <a href={publicUrl} target="_blank" rel="noreferrer" className="text-sm font-mono underline break-all text-green-900">{publicUrl}</a>
                      <button className="btn-ghost" onClick={() => copy('link', publicUrl)}>{copied === 'link' ? 'Copied' : 'Copy link'}</button>
                    </div>
                  )}
                  {linkedinText && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-green-800">LinkedIn post (copy and paste)</p>
                      <textarea readOnly rows={5} value={linkedinText}
                        className="w-full text-sm bg-white border border-green-200 rounded-lg px-3 py-2" />
                      <button className="btn-ghost" onClick={() => copy('li', linkedinText)}>{copied === 'li' ? 'Copied' : 'Copy LinkedIn text'}</button>
                    </div>
                  )}
                </div>
              )}
              <div className="flex gap-3 pt-1 flex-wrap">
                <Link href={`/dashboard/blog/${post.id}/edit`} className="btn-primary">Edit post</Link>
                {post.status === 'ready' && (
                  <button className="btn-primary" disabled={busy} onClick={() => act({ action: 'publish' })}>Publish</button>
                )}
                {post.status === 'published' && (
                  <button className="btn-ghost" disabled={busy} onClick={() => act({ action: 'unpublish' })}>Unpublish</button>
                )}
                {post.status !== 'published' && (
                  <button className="btn-ghost" disabled={busy} onClick={() => act({ action: 'regenerate' })}>
                    Regenerate post
                  </button>
                )}
              </div>
              {post.status === 'ready' && !brandSlug && (
                <p className="text-xs text-amber-700">
                  You haven’t claimed a Blog URL yet. <Link href="/dashboard/blog" className="underline">Claim it here</Link> before publishing.
                </p>
              )}
              {message && <p className="text-sm text-red-600">{message}</p>}
            </div>

            {stats && (
              <div className="bg-white border border-neutral-100 rounded-2xl p-6 space-y-5">
                <p className="section-label">Traffic</p>
                <div className="grid grid-cols-3 gap-4">
                  {[
                    { label: 'Total views', value: stats.total },
                    { label: 'Last 7 days', value: stats.last7 },
                    { label: 'Visitors', value: stats.visitors },
                  ].map(s => (
                    <div key={s.label}>
                      <p className="text-3xl font-black leading-none">{s.value.toLocaleString()}</p>
                      <p className="text-[11px] text-neutral-400 mt-1">{s.label}</p>
                    </div>
                  ))}
                </div>
                {stats.total === 0 ? (
                  <p className="text-sm text-neutral-500">No views yet. Share your link. Bots and your own visits are not counted.</p>
                ) : (
                  <>
                    <div>
                      <p className="text-[11px] text-neutral-400 mb-2">Views per day, last 30 days</p>
                      <div className="flex items-end gap-[3px] h-16">
                        {stats.series.map(d => {
                          const max = Math.max(1, ...stats.series.map(x => x.views))
                          return (
                            <div key={d.day} title={`${d.day}: ${d.views}`} className="flex-1 bg-neutral-100 rounded-sm flex items-end" style={{ height: '100%' }}>
                              <div className="w-full bg-black rounded-sm" style={{ height: `${d.views ? Math.max(8, (d.views / max) * 100) : 0}%` }} />
                            </div>
                          )
                        })}
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-5">
                      {([['Where visitors came from', stats.sources], ['Devices', stats.devices], ['Countries', stats.countries]] as const).map(([title, rows]) => (
                        <div key={title}>
                          <p className="text-[11px] text-neutral-400 mb-2">{title}</p>
                          {rows.length === 0 ? <p className="text-xs text-neutral-300">No data</p> : (
                            <ul className="space-y-1">
                              {rows.map(r => (
                                <li key={r.name} className="flex justify-between text-sm gap-2">
                                  <span className="truncate">{r.name}</span>
                                  <span className="font-mono text-neutral-500">{r.count}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <p className="text-[11px] text-neutral-300">
                  Anonymous counts only: no cookies, no IP addresses stored. A visitor is a daily-rotating anonymous ID, so this shows groups, not named people.
                </p>
              </div>
            )}

            {report && (
              <div className="bg-white border border-neutral-100 rounded-2xl p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="section-label">SEO and quality checks</p>
                  <p className="text-xs text-neutral-500">
                    {report.errors > 0
                      ? <span className="text-red-600 font-semibold">{report.errors} must fix</span>
                      : <span className="text-green-600 font-semibold">No blocking issues</span>}
                    {' · '}{report.warns} to review · {passedChecks.length} passed
                  </p>
                </div>
                {failedChecks.length === 0 && <p className="text-sm text-green-700">All checks passed.</p>}
                <ul className="space-y-1.5">
                  {failedChecks.map(c => (
                    <li key={c.id} className="text-sm flex gap-2">
                      <span className={c.severity === 'error' ? 'text-red-600' : 'text-amber-600'}>{c.severity === 'error' ? '✕' : '!'}</span>
                      <span>
                        {c.label}
                        {c.detail && <span className="text-neutral-400"> — {c.detail}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                {passedChecks.length > 0 && (
                  <details className="text-xs text-neutral-500">
                    <summary className="cursor-pointer">Passed ({passedChecks.length})</summary>
                    <ul className="mt-2 space-y-1">{passedChecks.map(c => <li key={c.id}>✓ {c.label}</li>)}</ul>
                  </details>
                )}
              </div>
            )}

            <div className="bg-white border border-neutral-100 rounded-2xl p-8">
              <h1 className="text-3xl font-black tracking-tight leading-tight mb-6">{post.title}</h1>
              <div className="blog-prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(post.bodyMd ?? '') }} />
            </div>
          </>
        )}

        {post.status === 'awaiting_topic' && post.candidates && (
          <>
            <div className="bg-white border border-neutral-100 rounded-2xl p-5 space-y-2">
              <p className="section-label">Edit your topic and re-rate</p>
              <div className="flex gap-2">
                <input
                  value={editTopic}
                  onChange={e => setEditTopic(e.target.value)}
                  maxLength={300}
                  className="flex-1 border border-neutral-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-black"
                  placeholder="Type a topic"
                />
                <button className="btn-ghost" disabled={busy || !editTopic.trim()} onClick={() => act({ action: 'rerate', topic: editTopic })}>
                  Re-rate
                </button>
              </div>
            </div>

            {post.candidates.map((c, i) => {
              const v = VERDICT[c.verdict]
              return (
                <div key={i} className="bg-white border border-neutral-100 rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      {c.isUserTopic && <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 mb-1">Your topic</p>}
                      <h2 className="text-base font-bold leading-snug">{c.title}</h2>
                      <p className="text-xs text-neutral-500 mt-1">
                        Keyword: <span className="font-mono">{c.keyword}</span> · Intent: {c.intent}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-3xl font-black leading-none">{c.score}</p>
                      <p className="text-[10px] text-neutral-400">/ 100</p>
                      <span className={`inline-block mt-2 text-[11px] font-semibold border rounded-full px-2 py-0.5 ${v.cls}`}>{v.text}</span>
                    </div>
                  </div>

                  {c.angle && <p className="text-sm text-neutral-700"><span className="font-semibold">Angle:</span> {c.angle}</p>}

                  <div className="space-y-2">
                    {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map(k => (
                      <div key={k}>
                        <div className="flex justify-between text-xs">
                          <span className="text-neutral-600">{LABELS[k].name}</span>
                          <span className="font-mono text-neutral-500">{c.breakdown[k]}/{LABELS[k].max}</span>
                        </div>
                        <div className="h-1.5 bg-neutral-100 rounded-full mt-1">
                          <div className="h-1.5 bg-black rounded-full" style={{ width: `${(c.breakdown[k] / LABELS[k].max) * 100}%` }} />
                        </div>
                        {c.reasons[k] && <p className="text-[11px] text-neutral-400 mt-1">{c.reasons[k]}</p>}
                      </div>
                    ))}
                  </div>

                  {c.risks.length > 0 && (
                    <ul className="text-xs text-neutral-500 list-disc pl-4 space-y-0.5">
                      {c.risks.map((r, j) => <li key={j}>{r}</li>)}
                    </ul>
                  )}

                  <div className="flex items-center gap-4 pt-1">
                    <button
                      className="btn-primary"
                      disabled={busy || (c.verdict === 'weak' && !confirmWeak[i])}
                      onClick={() => act({ action: 'approve', index: i, writeAnyway: !!confirmWeak[i] })}
                    >
                      Approve this topic
                    </button>
                    {c.verdict === 'weak' && (
                      <label className="text-xs text-neutral-600 flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={!!confirmWeak[i]} onChange={e => setConfirmWeak(s => ({ ...s, [i]: e.target.checked }))} />
                        Write anyway
                      </label>
                    )}
                  </div>
                </div>
              )
            })}
            {message && <p className="text-sm text-red-600">{message}</p>}
          </>
        )}

        {post.research && post.research.sources.length > 0 && (
          <details className="bg-white border border-neutral-100 rounded-2xl p-5">
            <summary className="section-label cursor-pointer">Research sources ({post.research.sources.length})</summary>
            <ul className="mt-3 space-y-1 text-xs">
              {post.research.sources.map((s, i) => (
                <li key={i}><a href={s.url} target="_blank" rel="noreferrer" className="text-neutral-600 underline break-all">{s.title}</a></li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  )
}
