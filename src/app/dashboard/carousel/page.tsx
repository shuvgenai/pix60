'use client'

import React, { useState, useEffect } from 'react'
import { useJobList } from '@/hooks/usePipeline'
import type { Job } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import Link from 'next/link'
import { renderMarkup } from '@/lib/utils/markup-render'
import { api } from '@/lib/api-client'
import { CardActions } from '@/components/CardActions'
import { BACKGROUNDS } from '@/lib/slide-backgrounds'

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


export default function CarouselPage() {
  const { jobs, loading, refetch } = useJobList()
  const [handle, setHandle] = useState('')
  const deckJobs = jobs.filter(j => j.slides && j.slides.length > 0 && j.format !== 'reel')

  useEffect(() => {
    api.getProfile()
      .then(p => setHandle((p.instagramHandle ?? '').replace(/^@/, '')))
      .catch(() => {})
  }, [])

  return (
    <div className="p-8 max-w-5xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="mb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#86868B] mb-2">Finished Decks</p>
        <h1 className="text-3xl font-black text-[#1D1D1F] tracking-tight mb-2">Carousel</h1>
        <p className="text-[14px] text-[#86868B] leading-relaxed max-w-xl">
          Every finished carousel lives here as an editable deck. Edit any slide, swap its image, refine
          the whole deck with a prompt — then publish when you&apos;re ready.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-24">
          <div className="w-5 h-5 border-2 border-[#1D1D1F] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : deckJobs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.08] p-16 text-center">
          <p className="text-[14px] font-semibold text-[#86868B]">No decks yet</p>
          <p className="text-[12px] text-[#C7C7CC] mt-1">Run the pipeline to generate your first carousel.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {deckJobs.map(job => {
            const slides = job.slides!
            const hook = slides[0]
            const status = statusInfo(job)
            const edited = relTime(job.completedAt ?? job.startedAt)
            // Editor-picked background overrides the baked cover image — the
            // image was rendered before the user chose a color, so it'd show stale.
            const hasCustomBg = !!hook.background
            const theme = hasCustomBg ? BACKGROUNDS.find(b => b.key === hook.background) ?? BACKGROUNDS[0] : null
            const barTone = theme && theme.text === '#1D1D1F' ? 'text-black/40' : 'text-white/40'
            const bodyTone = theme && theme.text === '#1D1D1F' ? 'text-black' : 'text-white'
            const copyTone = theme && theme.text === '#1D1D1F' ? 'text-black/60' : 'text-white/60'

            return (
              <div key={job.id} className="group rounded-2xl overflow-hidden border border-black/[0.08] hover:border-black/[0.18] hover:shadow-[0_4px_24px_rgba(0,0,0,0.12)] transition-all duration-200">

                {/* Card preview — links to detail */}
                <Link href={`/dashboard/carousel/${job.id}`} className="block">
                  <div
                    className={`aspect-[4/5] relative flex flex-col justify-between p-5 overflow-hidden ${theme ? '' : 'bg-[#1D1D1F]'}`}
                    style={theme ? { background: theme.bg, ...(theme.patternStyle ?? {}) } : undefined}>
                    {/* Real slide art — actual published colors (only when no editor color override) */}
                    {!hasCustomBg && hook.imagePath ? (
                      <img
                        src={api.fileUrl(job.id, hook.imagePath)}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : null}
                    {!hasCustomBg && (
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/45" />
                    )}

                    {/* Top bar */}
                    <div className="relative flex items-center justify-between">
                      <span className={`text-[9px] font-bold tracking-widest ${barTone}`}>01 / {String(slides.length).padStart(2, '0')}</span>
                      <span className={`text-[9px] font-black tracking-[0.25em] ${barTone}`}>
                        {handle ? `@${handle}` : ''}
                      </span>
                    </div>
                    {/* Copy — image already has title/copy baked in when it exists; only show text fallback without one */}
                    {(hasCustomBg || !hook.imagePath) && (
                      <div className="relative space-y-2">
                        <p className={`text-[22px] font-black leading-tight tracking-tight line-clamp-4 ${bodyTone}`}>
                          {renderMarkup(hook.title)}
                        </p>
                        {hook.copy && (
                          <p className={`text-[12px] leading-snug line-clamp-2 ${copyTone}`}>{renderMarkup(hook.copy)}</p>
                        )}
                      </div>
                    )}
                    {/* Bottom bar */}
                    <div className="relative flex items-center justify-between">
                      <div className={`flex items-center gap-1.5 text-[9px] font-black tracking-wider px-2.5 py-1 rounded-full ${status.cls}`}>
                        {status.dot && <span className="w-1.5 h-1.5 rounded-full bg-[#1D1D1F] shrink-0" />}
                        {status.label}
                      </div>
                      <span className={`text-[10px] font-medium ${barTone}`}>{slides.length} slides</span>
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
