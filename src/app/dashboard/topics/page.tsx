'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, CalendarDays, Loader2, Search, ExternalLink } from 'lucide-react'
import { api } from '@/lib/api-client'
import { usePipeline } from '@/hooks/usePipeline'
import type { Job, Profile } from '@/lib/schemas'
import type { ScoutResult, ScoutSource } from '@/lib/scout'
import { ReelStartModal } from '@/components/ReelStartModal'

const SOURCE_LABELS: Record<ScoutSource, string> = {
  hn: 'Hacker News',
  huggingface: 'Hugging Face',
  producthunt: 'Product Hunt',
  github: 'GitHub',
  rss: 'RSS',
  perplexity: 'Perplexity',
}

// No LLM re-ranking (see spec) — a simple, stable score so promoteTopic's
// required numeric score reflects result order without an extra API call.
function scoreForResult(index: number): number {
  return Math.max(50, 90 - index * 3)
}

interface TopicEntry {
  jobId: string
  jobDate: string
  topicId: number
  rank: number
  title: string
  score: number
  evidence: string
  selected: boolean
  isCurrentJob: boolean
  isAtGate1: boolean
}

function formatDate(dateStr: string): string {
  const base = dateStr.slice(0, 10)
  const d = new Date(base + 'T12:00:00')
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function isWithinDays(dateStr: string, days: number): boolean {
  const base = dateStr.slice(0, 10)
  const jobDate = new Date(base + 'T00:00:00')
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  cutoff.setHours(0, 0, 0, 0)
  return jobDate >= cutoff
}

export default function TopicsPage() {
  const { job: activeJob, refetch } = usePipeline(5000)
  const [allJobs, setAllJobs] = useState<Job[]>([])
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loadingJobs, setLoadingJobs] = useState(true)
  const [promoting, setPromoting] = useState<string | null>(null)
  const [promoteError, setPromoteError] = useState<string | null>(null)
  const [reelToast, setReelToast] = useState<string | null>(null)
  const [reelModalTopic, setReelModalTopic] = useState<{ title: string; evidence: string; score: number } | null>(null)

  // Manual topic search
  const [searchPrompt, setSearchPrompt] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchResults, setSearchResults] = useState<ScoutResult[]>([])

  useEffect(() => {
    Promise.all([api.listJobs(), api.getProfile()])
      .then(([{ jobs }, p]) => {
        setAllJobs(jobs)
        setProfile(p as Profile)
      })
      .catch(() => {})
      .finally(() => setLoadingJobs(false))
  }, [])

  const topicsWindow = profile?.topicsWindow ?? 7

  const entries: TopicEntry[] = allJobs
    .filter(j => isWithinDays(j.date, topicsWindow) && j.topics && j.topics.length > 0)
    .flatMap(j =>
      (j.topics ?? []).map(t => ({
        jobId: j.id,
        jobDate: j.date,
        topicId: t.id,
        rank: t.rank,
        title: t.title,
        score: t.score,
        evidence: t.evidence,
        selected: t.selected,
        isCurrentJob: activeJob?.id === j.id,
        isAtGate1: activeJob?.id === j.id && activeJob?.currentGate === 1,
      }))
    )
    .sort((a, b) => {
      if (a.isCurrentJob !== b.isCurrentJob) return a.isCurrentJob ? -1 : 1
      if (a.jobDate !== b.jobDate) return b.jobDate.localeCompare(a.jobDate)
      return a.rank - b.rank
    })

  const grouped = new Map<string, TopicEntry[]>()
  for (const e of entries) {
    if (!grouped.has(e.jobId)) grouped.set(e.jobId, [])
    grouped.get(e.jobId)!.push(e)
  }

  async function handleSearch() {
    if (!searchPrompt.trim()) return
    setSearching(true)
    setSearchError(null)
    setSearchResults([])
    try {
      const { results } = await api.searchTopic(searchPrompt.trim())
      setSearchResults(results)
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : 'Research failed — try again')
    } finally {
      setSearching(false)
    }
  }

  async function handleLaunchSearch(result: ScoutResult, index: number, format: 'carousel' | 'reel' | 'motion_deck') {
    const score = scoreForResult(index)

    if (format === 'reel') {
      // Open modal — modal handles promoteTopic + optional upload
      setReelModalTopic({ title: result.title, evidence: result.snippet, score })
      return
    }

    const key = `search:${result.url}:${format}`
    setPromoting(key)
    setPromoteError(null)
    try {
      await api.promoteTopic({ title: result.title, evidence: result.snippet, score, format })
      setSearchResults([])
      setSearchPrompt('')
      await refetch()
    } catch (e) {
      setPromoteError(e instanceof Error ? e.message : 'Failed to launch')
    } finally {
      setPromoting(null)
    }
  }

  async function handleSelect(entry: TopicEntry, format: 'carousel' | 'reel' | 'motion_deck') {
    if (format === 'reel') {
      // Open modal — modal handles promoteTopic + optional upload
      setReelModalTopic({ title: entry.title, evidence: entry.evidence, score: entry.score })
      return
    }

    const key = `${entry.jobId}:${entry.topicId}:${format}`
    setPromoting(key)
    setPromoteError(null)
    try {
      if (entry.isAtGate1) {
        await api.approveGate(1, { selectedTopicId: entry.topicId })
      } else {
        await api.promoteTopic({ title: entry.title, evidence: entry.evidence, score: entry.score, format })
      }
      await refetch()
    } catch (e) {
      setPromoteError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setPromoting(null)
    }
  }

  async function setWindow(days: number) {
    if (!profile) return
    const updated = { ...profile, topicsWindow: days }
    setProfile(updated)
    await api.updateProfile(updated)
  }

  if (loadingJobs) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={20} className="text-zinc-300 animate-spin" />
      </div>
    )
  }

  return (
    <div className="p-6 md:p-8 max-w-3xl mx-auto space-y-6 animate-fade-in">

      {/* Reel start modal */}
      {reelModalTopic && (
        <ReelStartModal
          topic={reelModalTopic}
          onClose={() => setReelModalTopic(null)}
          onSuccess={() => {
            setReelModalTopic(null)
            setReelToast('Reel Carousel started — see the Reel tab')
            setTimeout(() => setReelToast(null), 5000)
            refetch()
          }}
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400 mb-1">Topics</p>
          <h1 className="text-[22px] font-black tracking-tight text-black">Topic Queue</h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Last {topicsWindow} days · click any topic to run it today
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 mt-1">
          <CalendarDays size={13} className="text-zinc-300" />
          {[7, 30].map(d => (
            <button
              key={d}
              onClick={() => setWindow(d)}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-all ${
                topicsWindow === d
                  ? 'bg-black text-white'
                  : 'text-zinc-400 hover:text-black border border-zinc-200 hover:border-zinc-400'
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* Manual Topic Search */}
      <div className="border border-zinc-100 rounded-2xl p-4 space-y-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400">Research a topic</p>
        <div className="flex gap-2">
          <input
            type="text"
            value={searchPrompt}
            onChange={e => setSearchPrompt(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !searching && handleSearch()}
            placeholder="Paste a URL, or type a topic — e.g. 'AI agents replacing SaaS in 2026'"
            className="flex-1 text-[13px] text-black border border-zinc-200 rounded-xl px-3 py-2 focus:outline-none focus:border-zinc-400 placeholder:text-zinc-300"
          />
          <button
            onClick={handleSearch}
            disabled={searching || !searchPrompt.trim()}
            className="flex items-center gap-1.5 text-[12px] font-bold px-4 py-2 rounded-xl bg-black text-white disabled:opacity-40 transition-opacity shrink-0"
          >
            {searching ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            {searching ? 'Researching…' : 'Research'}
          </button>
        </div>

        {searchError && (
          <p className="text-[12px] text-red-500 font-medium">{searchError}</p>
        )}

        {searchResults.length > 0 && (
          <div className="space-y-2">
            {searchResults.map((result, index) => (
              <div key={result.url} className="border border-zinc-200 rounded-xl p-4 space-y-2 bg-zinc-50">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <span className="inline-block text-[9px] font-black uppercase tracking-widest bg-zinc-900 text-white px-2 py-0.5 rounded-full mb-1">
                      {SOURCE_LABELS[result.source]}
                    </span>
                    <h3 className="text-[14px] font-bold text-black leading-snug">{result.title}</h3>
                  </div>
                </div>
                <p className="text-[12px] text-zinc-500 leading-relaxed">{result.snippet}</p>
                <a
                  href={result.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-black transition-colors"
                >
                  <ExternalLink size={10} strokeWidth={2} />
                  {result.url.replace(/^https?:\/\//, '').slice(0, 60)}
                </a>
                <div className="flex items-center gap-2 pt-1">
                  {(['carousel', 'reel', 'motion_deck'] as const).map(fmt => {
                    const fmtKey = `search:${result.url}:${fmt}`
                    const isFmtBusy = promoting === fmtKey
                    return (
                      <button
                        key={fmt}
                        onClick={() => handleLaunchSearch(result, index, fmt)}
                        disabled={!!promoting}
                        className={`text-[11px] font-bold px-3 py-1.5 rounded-full border transition-all disabled:opacity-40 flex items-center gap-1.5 ${
                          isFmtBusy
                            ? 'border-black bg-black text-white'
                            : 'border-zinc-200 text-zinc-500 hover:border-zinc-900 hover:text-black'
                        }`}
                      >
                        {isFmtBusy ? (
                          <><Loader2 size={10} className="animate-spin" /> Starting…</>
                        ) : fmt === 'carousel' ? '📸 Carousel' : fmt === 'reel' ? '🎬 Reel' : '🎞️ Motion Deck'}
                      </button>
                    )
                  })}
                  <button
                    onClick={() => setSearchResults(prev => prev.filter(r => r.url !== result.url))}
                    disabled={!!promoting}
                    className="text-[11px] text-zinc-300 hover:text-zinc-500 disabled:opacity-40 transition-colors ml-auto"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {reelToast && (
        <div className="rounded-xl bg-black text-white text-[12px] font-medium px-4 py-3">
          🎬 {reelToast}
        </div>
      )}

      {promoteError && (
        <p className="text-[12px] text-red-500 font-medium">{promoteError}</p>
      )}

      {grouped.size === 0 ? (
        <div className="border border-zinc-100 rounded-2xl p-10 text-center">
          <p className="text-[13px] text-zinc-400">
            No topics in the last {topicsWindow} days. Run the pipeline to generate some.
          </p>
        </div>
      ) : (
        Array.from(grouped.entries()).map(([jobId, group]) => {
          const first = group[0]
          return (
            <div key={jobId}>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400">
                  {formatDate(first.jobDate)}
                </span>
                {first.isCurrentJob && (
                  <span className="text-[9px] font-black uppercase tracking-widest bg-black text-white px-2 py-0.5 rounded-full">
                    Active
                  </span>
                )}
                <div className="h-px flex-1 bg-zinc-100" />
              </div>

              <div className="space-y-2">
                {group.map(entry => {
                  const key = `${entry.jobId}:${entry.topicId}`

                  // Show fork buttons on all topics: Gate-1 approve, historical, or re-fork already-selected
                  const showSelect = entry.isAtGate1 || !entry.isCurrentJob

                  return (
                    <div
                      key={key}
                      className={`rounded-2xl border p-4 transition-all ${
                        entry.selected ? 'border-black bg-black/[0.02]' : 'border-zinc-100 hover:border-zinc-200'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-[11px] font-black shrink-0 ${
                          entry.selected ? 'bg-black text-white' : 'bg-zinc-100 text-zinc-400'
                        }`}>
                          {entry.rank}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2 flex-wrap mb-1">
                            <h3 className="text-[14px] font-bold text-black leading-snug">{entry.title}</h3>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] font-black font-mono bg-zinc-900 text-white px-2 py-0.5 rounded-full">
                                {entry.score}
                              </span>
                              {entry.selected && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-black bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-full">
                                  <CheckCircle2 size={9} strokeWidth={2.5} /> Selected
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="text-[12px] text-zinc-500 leading-relaxed mb-2">{entry.evidence}</p>

                          {showSelect && (
                            <div className="flex items-center gap-2">
                              {(['carousel', 'reel', 'motion_deck'] as const).map(fmt => {
                                const fmtKey = `${entry.jobId}:${entry.topicId}:${fmt}`
                                const isFmtBusy = promoting === fmtKey
                                return (
                                  <button
                                    key={fmt}
                                    onClick={() => handleSelect(entry, fmt)}
                                    disabled={!!promoting}
                                    className={`text-[11px] font-bold px-3 py-1.5 rounded-full border transition-all disabled:opacity-40 flex items-center gap-1.5 ${
                                      isFmtBusy
                                        ? 'border-black bg-black text-white'
                                        : 'border-zinc-200 text-zinc-500 hover:border-zinc-900 hover:text-black'
                                    }`}
                                  >
                                    {isFmtBusy ? (
                                      <><Loader2 size={10} className="animate-spin" /> Starting…</>
                                    ) : fmt === 'carousel' ? (
                                      '📸 Carousel'
                                    ) : fmt === 'reel' ? (
                                      '🎬 Reel'
                                    ) : (
                                      '🎞️ Motion Deck'
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          )}

                          {entry.selected && !entry.isAtGate1 && (
                            <p className="text-[11px] text-zinc-400">
                              {entry.isCurrentJob ? 'Locked in — pipeline continuing' : 'Used in this run'}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
