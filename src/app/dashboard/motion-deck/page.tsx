'use client'

import React, { useState, useEffect } from 'react'
import { useJobList } from '@/hooks/usePipeline'
import type { Job } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import Link from 'next/link'
import { renderMarkup } from '@/lib/utils/markup-render'
import { api } from '@/lib/api-client'
import { CardActions } from '@/components/CardActions'

function relTime(iso: string | null | undefined) {
  if (!iso) return null
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 2) return 'Edited just now'
  if (mins < 60) return `Edited ${mins} min ago`
  const h = Math.floor(mins / 60)
  if (h < 24) return `Edited ${h}h ago`
  if (h < 48) return 'Edited yesterday'
  return `Edited ${Math.floor(h / 24)} days ago`
}

function statusInfo(job: { status: string; publishResult: Job['publishResult'] }) {
  const result = job.publishResult
  if (result && !isPublishResultBlocked(result)) {
    if (result.simulated) return { label: 'SAVED', dot: false, cls: 'bg-white border border-black/15 text-[#86868B]' }
    return { label: 'PUBLISHED', dot: true, cls: 'bg-white border border-black/15 text-[#1D1D1F]' }
  }
  if (job.status === 'done') return { label: 'READY', dot: false, cls: 'bg-[#1D1D1F] text-white' }
  return { label: 'DRAFT', dot: false, cls: 'bg-white border border-black/15 text-[#86868B]' }
}

export default function MotionDeckPage() {
  const { jobs, loading, refetch } = useJobList()
  const [handle, setHandle] = useState('')
  const deckJobs = jobs.filter(j => j.format === 'motion_deck')

  useEffect(() => {
    api.getProfile()
      .then(p => setHandle((p.instagramHandle ?? '').replace(/^@/, '')))
      .catch(() => {})
  }, [])

  return (
    <div className="p-8 max-w-5xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="mb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#86868B] mb-2">Finished Motion Decks</p>
        <h1 className="text-3xl font-black text-[#1D1D1F] tracking-tight mb-2">Motion Deck</h1>
        <p className="text-[14px] text-[#86868B] leading-relaxed max-w-xl">
          Every finished motion deck lives here. Edit any scene&apos;s narration or copy, refine the deck — then publish when you&apos;re ready.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-24">
          <div className="w-5 h-5 border-2 border-[#1D1D1F] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : deckJobs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.08] p-16 text-center">
          <p className="text-[14px] font-semibold text-[#86868B]">No motion decks yet</p>
          <p className="text-[12px] text-[#C7C7CC] mt-1">Run the pipeline with Motion Deck format to generate your first one.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {deckJobs.map(job => {
            const scenes = job.motionScenes ?? []
            const hook = scenes[0]
            const status = statusInfo(job)
            const edited = relTime(job.completedAt ?? job.startedAt)
            const hookHeadline = hook?.content?.headline
            const hookBody = hook?.content?.body ?? hook?.content?.longformText

            return (
              <div key={job.id} className="group rounded-2xl overflow-hidden border border-black/[0.08] hover:border-black/[0.18] hover:shadow-[0_4px_24px_rgba(0,0,0,0.12)] transition-all duration-200">

                {/* Card preview — links to the read-only view page (video + publish) */}
                <Link href={`/dashboard/motion-deck/${job.id}`} className="block">
                  <div className="aspect-[4/5] bg-[#1D1D1F] relative flex flex-col justify-between p-5 overflow-hidden">
                    {/* Real rendered frame — actual published colors */}
                    {job.finalVideoPath ? (
                      <video
                        src={api.videoUrl(job.id)}
                        muted
                        playsInline
                        preload="metadata"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : null}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/45" />

                    {/* Top bar */}
                    <div className="relative flex items-center justify-between">
                      <span className="text-[9px] font-bold tracking-widest text-white/40">01 / {String(scenes.length).padStart(2, '0')}</span>
                      <span className="text-[9px] font-black tracking-[0.25em] text-white/40">
                        {handle ? `@${handle}` : ''}
                      </span>
                    </div>
                    {/* Copy — video frame already has headline/body baked in when it exists; only show text fallback without one */}
                    {!hook ? (
                      <p className="relative text-[14px] text-white/40 italic">Awaiting Gate 1 approval…</p>
                    ) : !job.finalVideoPath ? (
                      <div className="relative space-y-2">
                        <p className="text-[22px] font-black text-white leading-tight tracking-tight line-clamp-4">
                          {renderMarkup(hookHeadline ?? '')}
                        </p>
                        {hookBody && (
                          <p className="text-[12px] text-white/60 leading-snug line-clamp-2">{renderMarkup(hookBody)}</p>
                        )}
                      </div>
                    ) : null}
                    {/* Bottom bar */}
                    <div className="relative flex items-center justify-between">
                      <div className={`flex items-center gap-1.5 text-[9px] font-black tracking-wider px-2.5 py-1 rounded-full ${status.cls}`}>
                        {status.dot && <span className="w-1.5 h-1.5 rounded-full bg-[#1D1D1F] shrink-0" />}
                        {status.label}
                      </div>
                      <span className="text-[10px] text-white/40 font-medium">{scenes.length} scenes</span>
                    </div>

                    {/* hover tint */}
                    <div className="absolute inset-0 bg-white/0 group-hover:bg-white/[0.03] transition-colors" />
                  </div>
                </Link>

                {/* Meta + action icons */}
                <div className="bg-white px-4 pt-3 pb-3.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-[#1D1D1F] leading-snug line-clamp-1 mb-0.5">
                      {job.topic ?? 'Untitled'}
                    </p>
                    {edited && (
                      <p className="text-[11px] text-[#C7C7CC]">{edited}</p>
                    )}
                  </div>
                  <CardActions job={job} onRefetch={refetch} />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
