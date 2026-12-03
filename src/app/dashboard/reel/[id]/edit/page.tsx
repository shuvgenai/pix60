'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { api } from '@/lib/api-client'
import type { Job, Slide, ReelSlot } from '@/lib/schemas'
import { ChevronLeft, RefreshCw, Loader2, Save } from 'lucide-react'
import { SlotEditor } from '@/components/SlotEditor'

function isExpired(iso: string | undefined): boolean {
  if (!iso) return false
  return Date.now() > new Date(iso).getTime()
}

// ── Inline video / image preview per slide ────────────────────────────────────
function SlidePreview({ slide, slot, jobId }: { slide: Slide; slot: ReelSlot | undefined; jobId: string }) {
  // Upload slot with no clip yet — prompt user to upload
  if (slot?.mediaType === 'video' && slot.source === 'upload' && !slot.clipUrl) {
    return (
      <div className="w-full aspect-[4/5] rounded-xl bg-amber-50 border border-dashed border-amber-300 flex flex-col items-center justify-center gap-1.5 p-3">
        <span className="text-[20px] text-amber-500">↑</span>
        <p className="text-[10px] font-bold text-amber-700 text-center leading-tight">No clip uploaded yet</p>
        <p className="text-[9px] text-amber-600 text-center leading-tight">Use &ldquo;Slot layout&rdquo; below to upload</p>
      </div>
    )
  }

  const isVideo =
    slot?.mediaType === 'video' &&
    !!slot.clipUrl &&
    !isExpired(slot.videoExpiresAt)

  if (isVideo) {
    return (
      <div className="w-full aspect-[4/5] rounded-xl overflow-hidden bg-black">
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

  const imgUrl = slide.imagePath ? api.fileUrl(jobId, slide.imagePath) : null
  if (imgUrl) {
    return (
      <div className="w-full aspect-[4/5] rounded-xl overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imgUrl} alt={slide.title} className="w-full h-full object-cover" draggable={false} />
      </div>
    )
  }

  return (
    <div className="w-full aspect-[4/5] rounded-xl bg-[#1D1D1F] flex items-center justify-center">
      <span className="text-[10px] font-bold text-white/30 uppercase tracking-widest">No image</span>
    </div>
  )
}

// ── Per-slide edit card ───────────────────────────────────────────────────────
function SlideEditCard({
  slide,
  slot,
  jobId,
  onSaved,
  rerenderBusy,
  onRerender,
}: {
  slide: Slide
  slot: ReelSlot | undefined
  jobId: string
  onSaved: (updated: Slide) => void
  rerenderBusy: boolean
  onRerender: () => void
}) {
  const [title, setTitle] = useState(slide.title)
  const [copy, setCopy] = useState(slide.copy ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Keep local state in sync if parent reloads slide (e.g. after re-render)
  useEffect(() => { setTitle(slide.title) }, [slide.title])
  useEffect(() => { setCopy(slide.copy ?? '') }, [slide.copy])

  const dirty = title !== slide.title || copy !== (slide.copy ?? '')

  async function handleSave() {
    if (!dirty) return
    setSaving(true)
    setError(null)
    try {
      await api.editSlide(jobId, slide.id, { title, copy })
      onSaved({ ...slide, title, copy })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const isVideo = slot?.mediaType === 'video'

  return (
    <div className="rounded-2xl border border-zinc-200 overflow-hidden">
      {/* Preview */}
      <div className="p-4 bg-zinc-50">
        <div className="max-w-[200px] mx-auto">
          <SlidePreview slide={slide} slot={slot} jobId={jobId} />
        </div>
      </div>

      {/* Edit fields */}
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
            slide.type === 'hook' ? 'bg-black text-white' :
            slide.type === 'cta'  ? 'bg-zinc-800 text-white' :
            'bg-zinc-100 text-zinc-600'
          }`}>{slide.type}</span>
          {isVideo && (
            <span className="text-[9px] font-bold text-white bg-black px-2 py-0.5 rounded-full">▶ Video</span>
          )}
          <span className="text-[9px] text-zinc-300 ml-auto">#{slide.id}</span>
        </div>

        <div className="space-y-2">
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Slide headline"
            className="w-full text-[13px] font-bold bg-white border border-zinc-200 focus:border-zinc-500 rounded-lg px-3 py-2 outline-none transition-colors"
          />
          <textarea
            value={copy}
            onChange={e => setCopy(e.target.value)}
            placeholder="Body copy"
            rows={3}
            className="w-full text-[12px] text-zinc-600 bg-white border border-zinc-200 focus:border-zinc-500 rounded-lg px-3 py-2 outline-none resize-none transition-colors"
          />
        </div>

        {error && (
          <p className="text-[11px] text-red-500 bg-red-50 rounded-lg px-3 py-2">{error}</p>
        )}

        <div className="flex items-center gap-2">
          <button
            onClick={handleSave}
            disabled={saving || !dirty}
            className="flex items-center gap-1.5 text-[11px] font-bold bg-black text-white px-3 py-1.5 rounded-lg disabled:opacity-40 transition-opacity"
          >
            {saving
              ? <Loader2 size={10} className="animate-spin" />
              : <Save size={10} />}
            {saved ? 'Saved ✓' : 'Save text'}
          </button>

          {/* Re-render button — video slots only */}
          {isVideo && (
            <button
              onClick={onRerender}
              disabled={rerenderBusy}
              title="Re-generate the video clip for this slot (~60 credits, 5-7 min)"
              className="flex items-center gap-1.5 text-[11px] font-semibold border border-zinc-200 text-zinc-600 hover:border-zinc-400 hover:text-black px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40"
            >
              {rerenderBusy
                ? <Loader2 size={10} className="animate-spin" />
                : <RefreshCw size={10} strokeWidth={2.5} />}
              {rerenderBusy ? 'Rendering…' : 'Re-render clip'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function ReelEditPage() {
  const params = useParams()
  const router = useRouter()
  const jobId = params.id as string

  const [job, setJob] = useState<Job | null>(null)
  const [slides, setSlides] = useState<Slide[]>([])
  const [reelSlots, setReelSlots] = useState<ReelSlot[]>([])
  const [slotsChanged, setSlotsChanged] = useState(false)
  const [savingSlots, setSavingSlots] = useState(false)
  const [slotsSaved, setSlotsSaved] = useState(false)
  const [slotError, setSlotError] = useState<string | null>(null)
  const [rerenderBusy, setRerenderBusy] = useState<Record<number, boolean>>({})
  const [rerenderError, setRerenderError] = useState<Record<number, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.getJob(jobId)
      .then(d => {
        setJob(d.job)
        setSlides(d.job.slides ?? [])
        setReelSlots(d.job.reelSlots ?? [])
      })
      .catch(() => setError('Job not found'))
  }, [jobId])

  function handleSlotsChange(updated: ReelSlot[]) {
    setReelSlots(updated)
    setSlotsChanged(true)
    setSlotsSaved(false)
  }

  async function handleSaveSlots() {
    setSavingSlots(true)
    setSlotError(null)
    try {
      await api.saveReelSlots(jobId, reelSlots)
      setSlotsChanged(false)
      setSlotsSaved(true)
      setTimeout(() => setSlotsSaved(false), 2000)
    } catch (e) {
      setSlotError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSavingSlots(false)
    }
  }

  async function handleRerender(slideId: number) {
    const confirmed = window.confirm(
      `Re-render clip for slide ${slideId}?\n\n` +
      `This calls Seedance (~60 credits) and takes 5–7 minutes.\n` +
      `Only the video for this one slide is regenerated.`
    )
    if (!confirmed) return

    setRerenderBusy(prev => ({ ...prev, [slideId]: true }))
    setRerenderError(prev => ({ ...prev, [slideId]: '' }))
    try {
      const { slot } = await api.regenerateClip(jobId, slideId)
      // Merge the updated slot back into local state
      setReelSlots(prev => prev.map(s => s.slideId === slideId ? slot : s))
    } catch (e) {
      setRerenderError(prev => ({
        ...prev,
        [slideId]: e instanceof Error ? e.message : 'Re-render failed',
      }))
    } finally {
      setRerenderBusy(prev => ({ ...prev, [slideId]: false }))
    }
  }

  // Build slot lookup by slideId
  const slotBySlideId = new Map<number, ReelSlot>(reelSlots.map(s => [s.slideId, s]))

  // slideTitles map for SlotEditor labels
  const slideTitles: Record<number, string> = Object.fromEntries(
    slides.map(s => [s.id, s.title])
  )

  if (error && !job) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-[13px] text-red-500">{error}</p>
        <button onClick={() => router.back()} className="text-[12px] text-zinc-400 hover:text-black">← Back</button>
      </div>
    )
  }
  if (!job || slides.length === 0) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── Breadcrumb header ── */}
      <div className="shrink-0 h-11 border-b border-black/[0.06] bg-[#F5F5F7]/80 backdrop-blur flex items-center gap-2 px-6">
        <button
          onClick={() => router.push('/dashboard/reel')}
          className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-black transition-colors font-medium"
        >
          <ChevronLeft size={12} strokeWidth={2.5} />
          All reels
        </button>
        <span className="text-zinc-300 text-[11px]">/</span>
        <button
          onClick={() => router.push(`/dashboard/reel/${jobId}`)}
          className="text-[11px] text-zinc-400 hover:text-black transition-colors font-medium"
        >
          View
        </button>
        <span className="text-zinc-300 text-[11px]">/</span>
        <span className="flex-1 text-[11px] font-semibold text-black uppercase tracking-wide truncate">
          Edit — {job.topic ?? 'Untitled'}
        </span>
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto p-6 space-y-8">

          {/* ── Job error banner ── */}
          {job.error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12px] text-red-700 leading-snug">
              <span className="font-bold block mb-0.5">Render failed</span>
              {job.error}
            </div>
          )}

          {/* ── Slides section ── */}
          <section>
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-4">Slides</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {slides.map(slide => {
                const slot = slotBySlideId.get(slide.id)
                return (
                  <div key={slide.id}>
                    <SlideEditCard
                      slide={slide}
                      slot={slot}
                      jobId={jobId}
                      onSaved={updated =>
                        setSlides(prev => prev.map(s => s.id === updated.id ? updated : s))
                      }
                      rerenderBusy={!!rerenderBusy[slide.id]}
                      onRerender={() => handleRerender(slide.id)}
                    />
                    {rerenderError[slide.id] && (
                      <p className="mt-1.5 text-[11px] text-red-500 bg-red-50 rounded-lg px-3 py-2">
                        {rerenderError[slide.id]}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </section>

          {/* ── Slot layout section ── */}
          {reelSlots.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-4">
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Slot layout</p>
                <div className="flex items-center gap-2">
                  {slotError && (
                    <p className="text-[11px] text-red-500">{slotError}</p>
                  )}
                  <button
                    onClick={handleSaveSlots}
                    disabled={savingSlots || !slotsChanged}
                    className="flex items-center gap-1.5 text-[11px] font-bold border border-zinc-200 hover:border-zinc-500 text-zinc-600 hover:text-black px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40"
                  >
                    {savingSlots
                      ? <Loader2 size={10} className="animate-spin" />
                      : <Save size={10} />}
                    {slotsSaved ? 'Saved ✓' : 'Save slots'}
                  </button>
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-zinc-200 p-4">
                <SlotEditor
                  slots={reelSlots}
                  onChange={handleSlotsChange}
                  slideTitles={slideTitles}
                  jobId={jobId}
                />
              </div>
              <p className="mt-2 text-[11px] text-zinc-400">
                Changing a slot from image to video (or vice versa) requires a new re-render to take effect.
              </p>
            </section>
          )}

        </div>
      </div>

    </div>
  )
}
