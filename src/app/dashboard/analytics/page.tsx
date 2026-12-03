'use client'

import React, { useState, useEffect, useCallback } from 'react'
import type { Job } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import type { AnalyticsSnapshot } from '@/lib/analytics'
import { renderMarkup } from '@/lib/utils/markup-render'
import { api } from '@/lib/api-client'
import { RefreshCw, Loader2 } from 'lucide-react'
import type { EvalScore, EvalSummary, SafetyReport } from '@/lib/eval-types'

interface Entry {
  job: Job
  latestSnapshot: AnalyticsSnapshot | null
  history: AnalyticsSnapshot[]
  evalScore: EvalScore | null
  safety: SafetyReport | null
}

function fmtDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function fmtMetric(v: number | null | undefined) {
  if (v === null || v === undefined) return '—'
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
}

const CHECK_LABELS: Record<string, string> = {
  'structure': 'Missing parts',
  'slide-count': 'Slide count',
  'hook-first-cta-last': 'Hook / CTA order',
  'copy-length': 'Text too long',
  'no-empty-text': 'Empty text',
  'no-platform-name': 'Platform name used',
  'emphasis-markup': 'Unpaired * marks',
  'caption-no-markdown': 'Markdown in caption',
  'caption-length': 'Caption too long',
  'hashtags': 'Hashtag count',
  'keywords': 'Too few keywords',
  'read': 'Unreadable content',
}

function QualityBadge({ score }: { score: EvalScore | null }) {
  if (!score) return <span className="text-[11px] text-[#C7C7CC]">Not scored</span>
  const clean = score.failed.length === 0
  return (
    <span className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full border ${clean ? 'border-black/15 text-[#1D1D1F]' : 'border-[#1D1D1F] bg-[#1D1D1F] text-white'}`}>
      {score.passed}/{score.total} {clean ? '✓' : '✗'}
    </span>
  )
}

function SafetyBadge({ report }: { report: SafetyReport | null }) {
  if (!report) return <span className="text-[11px] text-[#C7C7CC]">Safety not checked</span>
  const n = report.findings.length
  return (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${n === 0 ? 'border-black/15 text-[#1D1D1F]' : 'border-[#1D1D1F] bg-[#1D1D1F] text-white'}`}>
      {n === 0 ? 'Safety ✓' : `Safety: ${n} finding${n === 1 ? '' : 's'}`}
    </span>
  )
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const w = 72, h = 20
  const max = Math.max(...values), min = Math.min(...values)
  const range = max - min || 1
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / range) * h}`)
    .join(' ')
  return (
    <svg width={w} height={h} className="shrink-0">
      <polyline points={points} fill="none" stroke="#1D1D1F" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export default function AnalyticsPage() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [summary, setSummary] = useState<EvalSummary | null>(null)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  const [errorId, setErrorId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { entries: base, evalSummary } = await api.listAnalytics()
      setSummary(evalSummary)
      const withHistory = await Promise.all(base.map(async e => {
        try {
          const { snapshots } = await api.getAnalyticsHistory(e.job.id)
          return { ...e, history: snapshots }
        } catch {
          return { ...e, history: e.latestSnapshot ? [e.latestSnapshot] : [] }
        }
      }))
      setEntries(withHistory)
    } catch {
      setEntries([])
      setSummary(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleRefresh(jobId: string) {
    setRefreshingId(jobId)
    setErrorId(null)
    try {
      const { snapshot } = await api.refreshAnalytics(jobId)
      setEntries(prev => prev.map(e => e.job.id === jobId
        ? { ...e, latestSnapshot: snapshot, history: [...e.history, snapshot] }
        : e))
      if (snapshot.error) setErrorId(jobId)
    } catch {
      setErrorId(jobId)
    } finally {
      setRefreshingId(null)
    }
  }

  return (
    <div className="p-8 max-w-5xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="mb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#86868B] mb-2">Instagram Traction</p>
        <h1 className="text-3xl font-black text-[#1D1D1F] tracking-tight mb-2">Analytics</h1>
        <p className="text-[14px] text-[#86868B] leading-relaxed max-w-xl">
          Reach, saves, likes, comments and shares for every post you&apos;ve actually published to Instagram.
          Refresh a row any time to pull the latest numbers — nothing updates automatically.
        </p>
      </div>

      {!loading && summary && summary.scored > 0 && (
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-white rounded-2xl border border-black/[0.08] px-5 py-4">
            <p className="text-[22px] font-black text-[#1D1D1F] tabular-nums">{summary.clean}/{summary.scored}</p>
            <p className="text-[9px] font-semibold uppercase tracking-wide text-[#86868B]">Posts passing every quality check</p>
          </div>
          <div className="bg-white rounded-2xl border border-black/[0.08] px-5 py-4">
            <p className="text-[22px] font-black text-[#1D1D1F] leading-tight">
              {summary.topFailure ? CHECK_LABELS[summary.topFailure.id] ?? summary.topFailure.id : 'None'}
            </p>
            <p className="text-[9px] font-semibold uppercase tracking-wide text-[#86868B]">
              Most common problem{summary.topFailure ? ` · ${summary.topFailure.count} post(s)` : ''}
            </p>
          </div>
        </div>
      )}

      {!loading && entries.some(e => e.safety) && (
        <div className="bg-white rounded-2xl border border-black/[0.08] px-5 py-4 mb-4">
          <p className="text-[22px] font-black text-[#1D1D1F] tabular-nums">
            {entries.filter(e => e.safety?.findings.length === 0).length}/{entries.filter(e => e.safety).length}
          </p>
          <p className="text-[9px] font-semibold uppercase tracking-wide text-[#86868B]">Posts with no safety findings</p>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-24">
          <div className="w-5 h-5 border-2 border-[#1D1D1F] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.08] p-16 text-center">
          <p className="text-[14px] font-semibold text-[#86868B]">No published posts yet</p>
          <p className="text-[12px] text-[#C7C7CC] mt-1">Publish a carousel or reel to Instagram to see traction here.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-black/[0.08] divide-y divide-black/[0.06] overflow-hidden">
          {entries.map(({ job, latestSnapshot, history, evalScore, safety }) => {
            const hook = job.slides?.[0]
            const m = latestSnapshot?.metrics
            const trend = history.filter(s => s.metrics?.reach !== null && s.metrics?.reach !== undefined)
              .map(s => s.metrics!.reach as number)
            const isRefreshing = refreshingId === job.id
            const hasError = errorId === job.id && latestSnapshot?.error

            return (
              <div key={job.id} className="flex items-center gap-4 px-5 py-4">
                {/* Thumbnail */}
                <div className="w-14 h-[70px] rounded-lg bg-[#1D1D1F] shrink-0 flex items-center justify-center p-2 overflow-hidden">
                  <p className="text-[8px] font-black text-white/70 leading-tight text-center line-clamp-4">
                    {hook ? renderMarkup(hook.title) : job.topic ?? ''}
                  </p>
                </div>

                {/* Topic + date */}
                <div className="min-w-0 w-[220px] shrink-0">
                  <p className="text-[13px] font-bold text-[#1D1D1F] leading-snug line-clamp-1 mb-0.5">
                    {job.topic ?? 'Untitled'}
                  </p>
                  <p className="text-[11px] text-[#C7C7CC]">
                    Published {fmtDate(job.publishResult && !isPublishResultBlocked(job.publishResult) ? job.publishResult.publishedAt : null)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <QualityBadge score={evalScore} />
                    <SafetyBadge report={safety} />
                  </div>
                  {safety?.findings.map(f => (
                    <p key={`${f.rule}-${f.where}-${f.sample}`} className="text-[10px] text-[#1D1D1F] mt-1 line-clamp-1">
                      {f.label} in {f.where}{f.sample ? `: ${f.sample}` : ''}
                    </p>
                  ))}
                  {evalScore?.failed.map(f => (
                    <p key={f.id} title={f.reason} className="text-[10px] text-[#86868B] mt-1 line-clamp-1">
                      {CHECK_LABELS[f.id] ?? f.id}: {f.reason}
                    </p>
                  ))}
                </div>

                {/* Metrics */}
                {hasError ? (
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] text-red-500 font-medium">
                      Insights unavailable — check token permissions
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 grid grid-cols-4 gap-3">
                    {([['Reach', m?.reach], ['Likes', m?.likes], ['Comments', m?.comments], ['Saved', m?.saved]] as const).map(([label, val]) => (
                      <div key={label}>
                        <p className="text-[15px] font-black text-[#1D1D1F] tabular-nums">{fmtMetric(val)}</p>
                        <p className="text-[9px] font-semibold uppercase tracking-wide text-[#C7C7CC]">{label}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Sparkline */}
                <Sparkline values={trend} />

                {/* Refresh */}
                <button
                  onClick={() => handleRefresh(job.id)}
                  disabled={isRefreshing}
                  className="flex items-center gap-1.5 text-[11px] font-bold text-[#1D1D1F] bg-white border border-black/15 px-3 py-1.5 rounded-full hover:border-black/40 transition-colors disabled:opacity-40 shrink-0">
                  {isRefreshing
                    ? <Loader2 size={11} className="animate-spin" />
                    : <RefreshCw size={11} />}
                  Refresh
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
