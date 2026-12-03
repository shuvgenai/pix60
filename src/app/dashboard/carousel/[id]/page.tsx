'use client'

import { useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { api } from '@/lib/api-client'
import type { Job, Slide } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import {
  ChevronLeft, ChevronRight, Plus, Trash2, Sparkles,
  Pencil, ImageIcon, Wand2, Upload,
} from 'lucide-react'
import { renderMarkup } from '@/lib/utils/markup-render'
import { stripMarkup } from '@/lib/utils/markup'
import { DeckActions } from '@/components/DeckActions'
import { BACKGROUNDS, type BgKey } from '@/lib/slide-backgrounds'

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

// ── Filmstrip thumbnail ───────────────────────────────────────────────────────
function Thumb({ slide, active, bgKey, onClick }: {
  slide: Slide; active: boolean; bgKey: BgKey; onClick: () => void
}) {
  const theme = BACKGROUNDS.find(b => b.key === bgKey) ?? BACKGROUNDS[2]
  return (
    <button
      onClick={onClick}
      className={`shrink-0 w-[64px] aspect-[4/5] rounded-lg overflow-hidden border-2 transition-all duration-150 flex flex-col justify-between p-1.5 text-left
        ${active ? 'border-[#1D1D1F] shadow-[0_2px_8px_rgba(0,0,0,0.2)]' : 'border-transparent hover:border-[#C7C7CC]'}`}
      style={{ background: theme.bg, color: theme.text, ...(theme.patternStyle ?? {}) }}>
      <span className="text-[4px] font-bold opacity-40 tracking-wider">PIX60</span>
      <p className="text-[5.5px] font-black leading-tight line-clamp-4 px-0.5">{stripMarkup(slide.title)}</p>
      <span className="text-[4px] opacity-40">{slide.id}</span>
    </button>
  )
}

// ── Slide view (read-only) ────────────────────────────────────────────────────
function SlideView({ slide, jobId, idx, total, bgKey }: {
  slide: Slide; jobId: string; idx: number; total: number; bgKey: BgKey
}) {
  // Editor-picked background overrides the baked PNG — image was rendered
  // before the user chose a color, so it would show stale.
  const hasCustomBg = !!slide.background
  const theme = BACKGROUNDS.find(b => b.key === bgKey) ?? BACKGROUNDS[2]
  const imgUrl = !hasCustomBg && slide.imagePath ? api.fileUrl(jobId, slide.imagePath) : null
  if (hasCustomBg) {
    return (
      <div
        className="w-full max-w-[340px] aspect-[4/5] rounded-2xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.15)] border border-black/[0.08] flex flex-col justify-between p-6"
        style={{ background: theme.bg, color: theme.text, ...(theme.patternStyle ?? {}) }}>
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

// ── Slide stage ───────────────────────────────────────────────────────────────
function SlideStage({ slide, bgKey, onTitleChange, onCopyChange, titleRef }: {
  slide: Slide; bgKey: BgKey
  onTitleChange: (v: string) => void
  onCopyChange: (v: string) => void
  titleRef: React.RefObject<HTMLInputElement | null>
}) {
  const theme = BACKGROUNDS.find(b => b.key === bgKey) ?? BACKGROUNDS[2]

  return (
    <div
      className="w-full max-w-[340px] aspect-[4/5] rounded-2xl overflow-hidden shadow-[0_8px_40px_rgba(0,0,0,0.15)] border border-black/[0.08] flex flex-col justify-between relative"
      style={{ background: theme.bg, color: theme.text, ...(theme.patternStyle ?? {}) }}>
      {/* PNG not shown here — baked text would overlap editable fields */}
      <div className="relative z-10 flex flex-col h-full p-6 justify-between">
        {/* Top */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold tracking-widest opacity-40">07 / 08</span>
          <span className="text-[9px] font-black tracking-[0.3em] opacity-40">PIX60</span>
        </div>
        {/* Copy */}
        <div className="space-y-3 flex-1 flex flex-col justify-center py-4">
          <input
            ref={titleRef as React.RefObject<HTMLInputElement>}
            value={slide.title}
            onChange={e => onTitleChange(e.target.value)}
            placeholder="Slide headline"
            style={{ color: 'inherit' }}
            className="w-full bg-transparent outline-none text-[26px] font-black leading-tight tracking-tight placeholder:opacity-25"
          />
          <textarea
            value={slide.copy}
            onChange={e => onCopyChange(e.target.value)}
            placeholder="Body copy"
            rows={3}
            style={{ color: 'inherit' }}
            className="w-full bg-transparent outline-none resize-none text-[13px] opacity-75 leading-relaxed placeholder:opacity-25"
          />
        </div>
        {/* Bottom */}
        <span className="text-[9px] font-medium uppercase tracking-widest opacity-30">{slide.type}</span>
      </div>
    </div>
  )
}

// ── Main editor page ──────────────────────────────────────────────────────────
export default function CarouselEditorPage() {
  const params = useParams()
  const router = useRouter()
  const jobId = params.id as string

  const [job, setJob] = useState<Job | null>(null)
  const [slides, setSlides] = useState<Slide[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  // bg per slide index
  const [slideBgs, setSlideBgs] = useState<Record<number, BgKey>>({})
  const [saving, setSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)

  // Change image panel
  const [changeImgOpen, setChangeImgOpen] = useState(false)
  const [imgGenPrompt, setImgGenPrompt] = useState('')
  const [imgBusy, setImgBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Rewrite this slide
  const [slidePromptOpen, setSlidePromptOpen] = useState(false)
  const [slidePrompt, setSlidePrompt] = useState('')
  const [slidePromptBusy, setSlidePromptBusy] = useState(false)

  // Refine deck
  const [deckPrompt, setDeckPrompt] = useState('')
  const [deckBusy, setDeckBusy] = useState(false)

  const [publishBusy, setPublishBusy] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  const [publishLinkedInBusy, setPublishLinkedInBusy] = useState(false)
  const [mode, setMode] = useState<'view' | 'edit'>('view')

  const [error, setError] = useState<string | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const filmRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api.getJob(jobId)
      .then(d => {
        const loadedSlides = d.job.slides ?? []
        setJob(d.job)
        setSlides(loadedSlides)
        setSlideBgs(Object.fromEntries(
          loadedSlides.map((s, i) => [i, (s.background as BgKey) ?? 'white'])
        ))
        setLastSaved(d.job.completedAt ?? d.job.startedAt)
      })
      .catch(() => setError('Job not found'))
  }, [jobId])

  // Scroll filmstrip to active thumb + close image panel on slide change
  useEffect(() => {
    const el = filmRef.current?.children[activeIdx] as HTMLElement | undefined
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    setChangeImgOpen(false)
    setSlidePromptOpen(false)
  }, [activeIdx])

  function activeBg(): BgKey {
    return slideBgs[activeIdx] ?? 'white'
  }
  function setActiveBg(k: BgKey) {
    setSlideBgs(prev => ({ ...prev, [activeIdx]: k }))
    const updated = { ...activeSlide, background: k }
    setSlides(prev => prev.map(s => s.id === updated.id ? updated : s))
    setDirty(true)
  }

  const activeSlide = slides[activeIdx] ?? slides[0]

  function schedSave(updated: Slide) {
    setDirty(true)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { saveSlide(updated) }, 900)
  }

  async function saveSlide(updated: Slide) {
    setSaving(true)
    try {
      await api.editSlide(jobId, updated.id, { title: updated.title, copy: updated.copy, background: updated.background })
      setLastSaved(new Date().toISOString())
      setDirty(false)
    } catch {
      setError('Save failed')
    }
    setSaving(false)
  }

  function handleSaveNow() {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    saveSlide(activeSlide)
  }

  function updateTitle(v: string) {
    const updated = { ...activeSlide, title: v }
    setSlides(prev => prev.map(s => s.id === updated.id ? updated : s))
    schedSave(updated)
  }
  function updateCopy(v: string) {
    const updated = { ...activeSlide, copy: v }
    setSlides(prev => prev.map(s => s.id === updated.id ? updated : s))
    schedSave(updated)
  }

  async function handlePublish() {
    setPublishBusy(true)
    setPublishError(null)
    try {
      await api.rerunStage(jobId, 10)
      // Poll until publisher finishes (fire-and-forget on server side)
      let done = null
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 1500))
        const { job: polled } = await api.getJob(jobId)
        if (polled.status !== 'running') { done = polled; break }
      }
      if (!done) throw new Error('Timed out waiting for publish — check server logs')
      setJob(done)
      if (done.publishResult && isPublishResultBlocked(done.publishResult)) {
        setPublishError('Upgrade to publish — this deck could be live on Instagram in one click.')
      } else if (done.publishResult && !done.publishResult.simulated) {
        // real publish succeeded — nothing extra to do, job state updated above
      } else if (done.publishResult?.simulated) {
        setPublishError('Simulated — META credentials not configured')
      } else {
        setPublishError(done.error ?? 'Publish failed')
      }
    } catch (e) {
      setPublishError(e instanceof Error ? e.message : 'Publish failed')
    } finally {
      setPublishBusy(false)
    }
  }

  async function handlePublishLinkedIn() {
    setPublishLinkedInBusy(true)
    try {
      const { linkedInResult } = await api.publishToLinkedIn(jobId)
      setJob(prev => prev ? { ...prev, linkedInResult } : prev)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'LinkedIn publish failed')
    } finally {
      setPublishLinkedInBusy(false)
    }
  }

  async function handleAddSlide() {
    try {
      const data = await api.addSlide(jobId, { type: 'content', title: 'New Slide', copy: '' }) as { slides: Slide[] }
      setSlides(data.slides)
      setActiveIdx(data.slides.length - 1)
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
  }

  async function handleDeleteSlide() {
    if (slides.length <= 1) return
    const slideId = slides[activeIdx].id
    try {
      const data = await api.deleteSlide(jobId, slideId) as { slides: Slide[] }
      setSlides(data.slides)
      setActiveIdx(i => Math.min(i, data.slides.length - 1))
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
  }

  async function handleImageUpload(file: File) {
    setImgBusy(true)
    setError(null)
    try {
      const slideId = activeSlide.id
      const targetPath = `slides/slide_${String(slideId).padStart(2, '0')}.png`
      const uploaded = await api.uploadAsset(jobId, file, targetPath)
      const data = await api.editSlide(jobId, slideId, { imagePath: uploaded.path }) as { slide: Slide }
      setSlides(prev => prev.map(s => s.id === slideId ? data.slide : s))
      setChangeImgOpen(false)
      setLastSaved(new Date().toISOString())
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed') }
    setImgBusy(false)
  }

  async function handleImageGenerate() {
    if (!imgGenPrompt.trim()) return
    setImgBusy(true)
    setError(null)
    try {
      const slideId = activeSlide.id
      const data = await api.regenerateSlide(jobId, slideId, imgGenPrompt) as { slide: Slide; imagePath: string }
      setSlides(prev => prev.map(s => s.id === slideId ? { ...s, imagePath: data.imagePath } : s))
      setImgGenPrompt('')
      setChangeImgOpen(false)
      setLastSaved(new Date().toISOString())
    } catch (e) { setError(e instanceof Error ? e.message : 'Generate failed') }
    setImgBusy(false)
  }

  async function handleRewriteSlide() {
    if (!slidePrompt.trim()) return
    setSlidePromptBusy(true)
    setError(null)
    try {
      const data = await api.refineSlide(jobId, activeSlide.id, slidePrompt) as { slides: Slide[] }
      setSlides(data.slides)
      setSlidePrompt('')
      setSlidePromptOpen(false)
    } catch (e) { setError(e instanceof Error ? e.message : 'Refine failed') }
    setSlidePromptBusy(false)
  }

  async function handleRefineDeck() {
    if (!deckPrompt.trim()) return
    setDeckBusy(true)
    setError(null)
    try {
      const data = await api.refineDeck(jobId, deckPrompt) as { slides: Slide[] }
      setSlides(data.slides)
    } catch (e) { setError(e instanceof Error ? e.message : 'Refine failed') }
    setDeckBusy(false)
  }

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

  const isRealPublish = !!(job.publishResult && !isPublishResultBlocked(job.publishResult) && !job.publishResult.simulated)
  const statusLabel = isRealPublish ? 'PUBLISHED' : job.status === 'done' ? 'READY' : 'DRAFT'
  const editedLabel = saving ? 'Saving…' : relTime(lastSaved) ?? ''

  return (
    <div className="flex flex-col h-full overflow-hidden relative">

      {/* ── Breadcrumb header ── */}
      <div className="shrink-0 h-11 border-b border-black/[0.06] bg-[#F5F5F7]/80 backdrop-blur flex items-center gap-2 px-6">
        <button
          onClick={() => mode === 'edit' ? setMode('view') : router.push('/dashboard/carousel')}
          className="flex items-center gap-1.5 text-[11px] text-[#86868B] hover:text-[#1D1D1F] transition-colors font-medium">
          <ChevronLeft size={12} strokeWidth={2.5} />
          {mode === 'edit' ? 'View' : 'All carousels'}
        </button>
        <span className="text-[#D1D1D6] text-[11px]">/</span>
        <span className="flex-1 text-[11px] font-semibold text-[#1D1D1F] uppercase tracking-wide truncate">
          {job.topic ?? 'Untitled'}
        </span>
        {mode === 'view' && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setMode('edit')}
              className="flex items-center gap-1.5 text-[11px] font-semibold border border-black/10 bg-white rounded-lg px-3 py-1.5 hover:border-black/25 transition-colors text-[#1D1D1F]">
              <Pencil size={10} strokeWidth={2.5} />
              Edit
            </button>
            <DeckActions
              job={job}
              onPublish={handlePublish}
              publishBusy={publishBusy}
              publishError={publishError}
              onPublishLinkedIn={handlePublishLinkedIn}
              publishLinkedInBusy={publishLinkedInBusy}
              compact
            />
          </div>
        )}
      </div>

      {/* ── Body ── */}
      <div className="flex-1 flex overflow-hidden">

        {/* ── Center: stage + filmstrip ── */}
        <div className="flex-1 flex flex-col overflow-hidden">

          {/* Stage area */}
          <div
            className="flex-1 flex items-center justify-center overflow-hidden"
            style={{
              background: '#EBEBEB',
              backgroundImage: 'linear-gradient(rgba(0,0,0,0.05) 1px,transparent 1px),linear-gradient(90deg,rgba(0,0,0,0.05) 1px,transparent 1px)',
              backgroundSize: '24px 24px',
            }}>
            {mode === 'view' ? (
              <SlideView slide={activeSlide} jobId={jobId} idx={activeIdx} total={slides.length} bgKey={activeBg()} />
            ) : (
              <SlideStage
                slide={activeSlide}
                bgKey={activeBg()}
                onTitleChange={updateTitle}
                onCopyChange={updateCopy}
                titleRef={titleRef}
              />
            )}
          </div>

          {/* Filmstrip */}
          <div className="shrink-0 bg-white border-t border-black/[0.06]">
            {/* Nav row */}
            <div className="flex items-center justify-center gap-4 py-3 px-4">
              <button onClick={() => setActiveIdx(i => Math.max(0, i - 1))}
                disabled={activeIdx === 0}
                className="w-7 h-7 rounded-full border border-black/10 flex items-center justify-center text-[#86868B] hover:border-black/25 hover:text-[#1D1D1F] transition-all disabled:opacity-25">
                <ChevronLeft size={13} />
              </button>
              <span className="text-[12px] font-semibold text-[#86868B] min-w-[80px] text-center">
                Slide {activeIdx + 1} of {slides.length}
              </span>
              <button onClick={() => setActiveIdx(i => Math.min(slides.length - 1, i + 1))}
                disabled={activeIdx === slides.length - 1}
                className="w-7 h-7 rounded-full border border-black/10 flex items-center justify-center text-[#86868B] hover:border-black/25 hover:text-[#1D1D1F] transition-all disabled:opacity-25">
                <ChevronRight size={13} />
              </button>
            </div>

            {/* Thumbnail strip */}
            <div ref={filmRef} className="flex gap-2 overflow-x-auto px-4 pb-3" style={{ scrollbarWidth: 'none' }}>
              {slides.map((s, i) => (
                <Thumb
                  key={s.id}
                  slide={s}
                  active={i === activeIdx}
                  bgKey={slideBgs[i] ?? 'white'}
                  onClick={() => setActiveIdx(i)}
                />
              ))}
              {mode === 'edit' && (
                <button
                  onClick={handleAddSlide}
                  title="Add slide"
                  className="shrink-0 w-[64px] aspect-[4/5] rounded-lg border-2 border-dashed border-[#D1D1D6] flex items-center justify-center text-[#C7C7CC] hover:border-[#86868B] hover:text-[#86868B] transition-colors bg-[#FAFAFA]">
                  <Plus size={16} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ── Right panel (edit mode only) ── */}
        {mode === 'edit' && (
          <div className="w-[280px] shrink-0 border-l border-black/[0.06] bg-white overflow-y-auto flex flex-col">

            {/* Publish + Download block */}
            <div className="p-5 border-b border-black/[0.06]">
              <div className="flex items-center justify-between mb-3">
                <span className={`text-[10px] font-black tracking-widest px-2.5 py-1 rounded-full ${
                  statusLabel === 'PUBLISHED' ? 'bg-[#1D1D1F] text-white' :
                  statusLabel === 'READY'     ? 'bg-[#1D1D1F] text-white' :
                  'bg-[#F5F5F7] text-[#86868B]'
                }`}>{statusLabel}</span>
                <span className="text-[11px] text-[#C7C7CC]">{editedLabel}</span>
              </div>
              <button
                onClick={handleSaveNow}
                disabled={saving || !dirty}
                className="w-full flex items-center justify-center gap-1.5 text-[12px] font-bold bg-[#1D1D1F] text-white rounded-xl py-2.5 mb-3 disabled:opacity-40 hover:bg-black transition-colors">
                {saving
                  ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : dirty ? 'Save changes' : 'Saved'}
              </button>
              <DeckActions
                job={job}
                onPublish={handlePublish}
                publishBusy={publishBusy}
                publishError={publishError}
                onPublishLinkedIn={handlePublishLinkedIn}
                publishLinkedInBusy={publishLinkedInBusy}
              />
            </div>

            {/* This slide */}
            <div className="p-5 border-b border-black/[0.06] space-y-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#86868B]">This Slide</p>

              {/* Edit text / Change image */}
              <div className="flex gap-2">
                <button
                  onClick={() => { titleRef.current?.focus(); titleRef.current?.select() }}
                  className="flex-1 flex items-center justify-center gap-1.5 text-[12px] font-semibold border border-black/10 rounded-xl py-2 hover:bg-[#F5F5F7] transition-colors text-[#1D1D1F]">
                  <Pencil size={11} strokeWidth={2.5} />
                  Edit text
                </button>
                <button
                  onClick={() => { setChangeImgOpen(o => !o); setError(null) }}
                  className={`flex-1 flex items-center justify-center gap-1.5 text-[12px] font-semibold rounded-xl py-2 transition-colors border ${
                    changeImgOpen
                      ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                      : 'border-black/10 text-[#1D1D1F] hover:bg-[#F5F5F7]'
                  }`}>
                  <ImageIcon size={11} strokeWidth={2.5} />
                  Change image
                </button>
              </div>

              {/* Change image expanded panel */}
              {changeImgOpen && (
                <div className="bg-[#F5F5F7] rounded-xl p-3 space-y-2.5">
                  {/* Upload from device */}
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-widest text-[#86868B] mb-1.5">Upload from device</p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) handleImageUpload(f)
                        e.target.value = ''
                      }}
                    />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={imgBusy}
                      className="w-full flex items-center justify-center gap-1.5 text-[11px] font-semibold bg-white border border-black/10 rounded-lg py-2 hover:border-black/25 transition-colors disabled:opacity-40">
                      <Upload size={11} strokeWidth={2.5} />
                      Choose file…
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-px bg-black/8" />
                    <span className="text-[9px] text-[#C7C7CC] font-medium">or generate</span>
                    <div className="flex-1 h-px bg-black/8" />
                  </div>

                  {/* Generate with AI */}
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-widest text-[#86868B] mb-1.5">Generate with AI</p>
                    <input
                      value={imgGenPrompt}
                      onChange={e => setImgGenPrompt(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleImageGenerate()}
                      placeholder='e.g. "minimalist black and white cityscape"'
                      disabled={imgBusy}
                      className="w-full text-[11px] bg-white border border-black/10 focus:border-black/25 rounded-lg px-2.5 py-2 outline-none transition-colors placeholder:text-[#C7C7CC] disabled:opacity-40 mb-1.5"
                    />
                    <button
                      onClick={handleImageGenerate}
                      disabled={imgBusy || !imgGenPrompt.trim()}
                      className="w-full flex items-center justify-center gap-1.5 text-[11px] font-bold bg-[#1D1D1F] text-white rounded-lg py-2 disabled:opacity-40 transition-opacity">
                      {imgBusy
                        ? <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <><Wand2 size={11} /> Generate</>}
                    </button>
                  </div>
                </div>
              )}

              {/* Background swatches */}
              <div className="flex gap-2">
                {BACKGROUNDS.map(b => (
                  <button
                    key={b.key}
                    title={b.key}
                    onClick={() => setActiveBg(b.key)}
                    className={`w-8 h-8 rounded-lg border-2 transition-all shrink-0 ${
                      activeBg() === b.key ? 'border-[#1D1D1F] scale-110 shadow-sm' : 'border-black/10 hover:border-black/25'
                    }`}
                    style={{
                      background: b.bg,
                      ...(b.patternStyle ?? {}),
                    }}
                  />
                ))}
              </div>

              {/* Delete */}
              <button
                onClick={handleDeleteSlide}
                disabled={slides.length <= 1}
                className="w-full flex items-center justify-center gap-1.5 text-[12px] font-semibold border border-red-200 text-red-500 rounded-xl py-2 hover:bg-red-50 transition-colors disabled:opacity-30">
                <Trash2 size={11} strokeWidth={2.5} />
                Delete this slide
              </button>
            </div>

            {/* Rewrite this slide */}
            <div className="p-5 border-b border-black/[0.06] space-y-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#86868B]">Rewrite This Slide With a Prompt</p>
              {!slidePromptOpen ? (
                <button
                  onClick={() => setSlidePromptOpen(true)}
                  className="w-full flex items-center justify-center gap-1.5 text-[12px] font-semibold border border-black/10 rounded-xl py-2.5 hover:bg-[#F5F5F7] transition-colors text-[#1D1D1F]">
                  <Sparkles size={12} strokeWidth={2.5} />
                  Use a prompt
                </button>
              ) : (
                <div className="space-y-2">
                  <textarea
                    value={slidePrompt}
                    onChange={e => setSlidePrompt(e.target.value)}
                    placeholder={`e.g. "make it more direct"`}
                    rows={3}
                    className="w-full text-[12px] bg-[#F5F5F7] border border-transparent focus:border-black/15 rounded-xl px-3 py-2.5 outline-none resize-none transition-colors placeholder:text-[#C7C7CC]"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={handleRewriteSlide}
                      disabled={slidePromptBusy || !slidePrompt.trim()}
                      className="flex-1 flex items-center justify-center gap-1.5 text-[12px] font-bold bg-[#1D1D1F] text-white py-2 rounded-xl disabled:opacity-40">
                      {slidePromptBusy
                        ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <><Sparkles size={11} /> Rewrite</>}
                    </button>
                    <button onClick={() => { setSlidePromptOpen(false); setSlidePrompt('') }}
                      className="px-3 text-[12px] text-[#86868B] border border-black/10 rounded-xl hover:bg-[#F5F5F7] transition-colors">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Refine full deck */}
            <div className="p-5 space-y-3 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#86868B]">Refine the Whole Deck With a Prompt</p>
              <textarea
                value={deckPrompt}
                onChange={e => setDeckPrompt(e.target.value)}
                placeholder={`e.g. "rewrite for finance leaders and tighten every hook"`}
                rows={3}
                className="w-full text-[12px] bg-[#F5F5F7] border border-transparent focus:border-black/15 rounded-xl px-3 py-2.5 outline-none resize-none transition-colors placeholder:text-[#C7C7CC]"
              />
              <button
                onClick={handleRefineDeck}
                disabled={deckBusy || !deckPrompt.trim()}
                className="w-full flex items-center justify-center gap-2 text-[13px] font-bold bg-[#1D1D1F] text-white py-3 rounded-xl disabled:opacity-40 hover:bg-black transition-colors">
                {deckBusy
                  ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : <><Sparkles size={13} /> Refine deck</>}
              </button>
              <p className="text-[10px] text-[#C7C7CC]">Keeps your images &amp; slide count; rewrites the copy.</p>

              {error && (
                <p className="text-[11px] text-red-500 bg-red-50 rounded-xl px-3 py-2 mt-2">{error}</p>
              )}
            </div>
          </div>
        )}
      </div>

    </div>
  )
}
