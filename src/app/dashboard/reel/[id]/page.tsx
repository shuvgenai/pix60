'use client'

import { useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { api } from '@/lib/api-client'
import { SafetyPanel } from '@/components/SafetyPanel'
import type { Job, Slide, ReelSlot } from '@/lib/schemas'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { renderMarkup } from '@/lib/utils/markup-render'

function relTime(iso: string | null | undefined) {
  if (!iso) return null
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 2) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h ago`
  if (h < 48) return 'yesterday'
  return `${Math.floor(h / 24)} days ago`
}

function isExpired(iso: string | undefined): boolean {
  if (!iso) return false
  return Date.now() > new Date(iso).getTime()
}

// ── Single slide in the viewer ────────────────────────────────────────────────
function ReelSlideView({
  slide,
  slot,
  jobId,
  idx,
  total,
}: {
  slide: Slide
  slot: ReelSlot | undefined
  jobId: string
  idx: number
  total: number
}) {
  const isVideo =
    slot?.mediaType === 'video' &&
    !!slot.clipUrl &&
    !isExpired(slot.videoExpiresAt)

  if (isVideo) {
    return (
      <div className="w-full max-w-[340px] aspect-[4/5] rounded-2xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.15)] border border-black/[0.08] bg-black">
        <video
          src={slot!.clipUrl}
          controls
          playsInline
          muted={!slot!.audio}
          className="w-full h-full object-cover"
        />
      </div>
    )
  }

  // Image or text-card fallback (mirrors carousel SlideView)
  const imgUrl = slide.imagePath ? api.fileUrl(jobId, slide.imagePath) : null
  if (imgUrl) {
    return (
      <div className="w-full max-w-[340px] aspect-[4/5] rounded-2xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.15)] border border-black/[0.08]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imgUrl} alt={slide.title} className="w-full h-full object-cover" draggable={false} />
      </div>
    )
  }

  return (
    <div className="w-full max-w-[340px] aspect-[4/5] rounded-2xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.15)] border border-black/[0.08] bg-[#1D1D1F] text-white flex flex-col justify-between p-6">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold tracking-widest opacity-40">
          {String(idx + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </span>
      </div>
      <div className="space-y-3">
        <p className="text-[26px] font-black leading-tight tracking-tight">{renderMarkup(slide.title)}</p>
        {slide.copy && <p className="text-[13px] opacity-75 leading-relaxed">{renderMarkup(slide.copy)}</p>}
      </div>
      <span className="text-[9px] font-medium uppercase tracking-widest opacity-30">{slide.type}</span>
    </div>
  )
}

// ── Filmstrip thumbnail ───────────────────────────────────────────────────────
function Thumb({
  slide,
  slot,
  active,
  onClick,
}: {
  slide: Slide
  slot: ReelSlot | undefined
  active: boolean
  onClick: () => void
}) {
  const isVideo =
    slot?.mediaType === 'video' &&
    !!slot.clipUrl &&
    !isExpired(slot.videoExpiresAt)

  return (
    <button
      onClick={onClick}
      className={`shrink-0 w-[64px] aspect-[4/5] rounded-lg overflow-hidden border-2 transition-all duration-150 flex flex-col justify-between p-1.5 text-left bg-[#1D1D1F] text-white
        ${active ? 'border-[#1D1D1F] shadow-[0_2px_8px_rgba(0,0,0,0.2)]' : 'border-transparent hover:border-[#C7C7CC]'}`}
    >
      <span className="text-[4px] font-bold opacity-40 tracking-wider">
        {isVideo ? '▶ VIDEO' : 'IMG'}
      </span>
      <p className="text-[5.5px] font-black leading-tight line-clamp-4 px-0.5">{slide.title}</p>
      <span className="text-[4px] opacity-40">{slide.id}</span>
    </button>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function ReelViewerPage() {
  const params = useParams()
  const router = useRouter()
  const jobId = params.id as string

  const [job, setJob] = useState<Job | null>(null)
  const [slides, setSlides] = useState<Slide[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const filmRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api.getJob(jobId)
      .then(d => {
        setJob(d.job)
        setSlides(d.job.slides ?? [])
      })
      .catch(() => setError('Job not found'))
  }, [jobId])

  // Scroll filmstrip to active thumb
  useEffect(() => {
    const el = filmRef.current?.children[activeIdx] as HTMLElement | undefined
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [activeIdx])

  if (error && !job) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-[13px] text-red-500">{error}</p>
        <button onClick={() => router.back()} className="text-[12px] text-[#86868B] hover:text-[#1D1D1F]">← Back</button>
      </div>
    )
  }
  if (!job || slides.length === 0) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-5 h-5 border-2 border-[#1D1D1F] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  // Build slot lookup by slideId
  const slotBySlideId = new Map<number, ReelSlot>(
    (job.reelSlots ?? []).map(s => [s.slideId, s])
  )

  const activeSlide = slides[activeIdx]
  const activeSlot = slotBySlideId.get(activeSlide.id)

  const videoCount = (job.reelSlots ?? []).filter(
    s => s.mediaType === 'video' && s.clipUrl && !isExpired(s.videoExpiresAt)
  ).length

  return (
    <div className="flex flex-col h-full overflow-hidden relative">

      {/* ── Breadcrumb header ── */}
      <div className="shrink-0 h-11 border-b border-black/[0.06] bg-[#F5F5F7]/80 backdrop-blur flex items-center gap-2 px-6">
        <button
          onClick={() => router.push('/dashboard/reel')}
          className="flex items-center gap-1.5 text-[11px] text-[#86868B] hover:text-[#1D1D1F] transition-colors font-medium"
        >
          <ChevronLeft size={12} strokeWidth={2.5} />
          All reels
        </button>
        <span className="text-[#D1D1D6] text-[11px]">/</span>
        <span className="flex-1 text-[11px] font-semibold text-[#1D1D1F] uppercase tracking-wide truncate">
          {job.topic ?? 'Untitled'}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <SafetyPanel job={job} compact />
          {videoCount > 0 && (
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#1D1D1F] text-white">
              {videoCount} clip{videoCount !== 1 ? 's' : ''}
            </span>
          )}
          <span className="text-[10px] text-[#86868B]">
            {relTime(job.completedAt ?? job.startedAt)}
          </span>
        </div>
      </div>

      {/* ── Body ── */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Stage */}
        <div
          className="flex-1 flex items-center justify-center overflow-hidden"
          style={{
            background: '#EBEBEB',
            backgroundImage: 'linear-gradient(rgba(0,0,0,0.05) 1px,transparent 1px),linear-gradient(90deg,rgba(0,0,0,0.05) 1px,transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        >
          <ReelSlideView
            slide={activeSlide}
            slot={activeSlot}
            jobId={jobId}
            idx={activeIdx}
            total={slides.length}
          />
        </div>

        {/* Filmstrip */}
        <div className="shrink-0 bg-white border-t border-black/[0.06]">
          {/* Nav row */}
          <div className="flex items-center justify-center gap-4 py-3 px-4">
            <button
              onClick={() => setActiveIdx(i => Math.max(0, i - 1))}
              disabled={activeIdx === 0}
              className="w-7 h-7 rounded-full border border-black/10 flex items-center justify-center text-[#86868B] hover:border-black/25 hover:text-[#1D1D1F] transition-all disabled:opacity-25"
            >
              <ChevronLeft size={13} />
            </button>
            <span className="text-[12px] font-semibold text-[#86868B] min-w-[80px] text-center">
              Slide {activeIdx + 1} of {slides.length}
            </span>
            <button
              onClick={() => setActiveIdx(i => Math.min(slides.length - 1, i + 1))}
              disabled={activeIdx === slides.length - 1}
              className="w-7 h-7 rounded-full border border-black/10 flex items-center justify-center text-[#86868B] hover:border-black/25 hover:text-[#1D1D1F] transition-all disabled:opacity-25"
            >
              <ChevronRight size={13} />
            </button>
          </div>

          {/* Thumbnail strip */}
          <div
            ref={filmRef}
            className="flex gap-2 overflow-x-auto px-4 pb-3"
            style={{ scrollbarWidth: 'none' }}
          >
            {slides.map((s, i) => (
              <Thumb
                key={s.id}
                slide={s}
                slot={slotBySlideId.get(s.id)}
                active={i === activeIdx}
                onClick={() => setActiveIdx(i)}
              />
            ))}
          </div>
        </div>
      </div>

    </div>
  )
}
