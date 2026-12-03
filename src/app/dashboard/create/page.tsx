'use client'

import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, X, ImageIcon, Zap } from 'lucide-react'
import { api } from '@/lib/api-client'
import { ReelStartModal } from '@/components/ReelStartModal'

const DECK_PATTERNS = [
  { id: 'listicle',      label: 'Listicle',       description: 'Numbered text-led points' },
  { id: 'stat-led',      label: 'Stat-Led',        description: 'Big number anchors each slide' },
  { id: 'number-led',    label: 'Number-Led',      description: 'Ordinal drives the flow' },
  { id: 'vs-comparison', label: 'VS Comparison',   description: 'Two-column contrast per slide' },
  { id: 'showcase',      label: 'Showcase',        description: 'Image-first with annotation' },
  { id: 'mixed',         label: 'AI Picks',        description: 'Claude chooses per slide' },
] as const

const MAX_FILES = 3
const MAX_SIZE = 10 * 1024 * 1024
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']

interface ImageFile {
  file: File
  preview: string
}

export default function CreatePage() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [prompt, setPrompt] = useState('')
  const [format, setFormat] = useState<'carousel' | 'reel' | 'motion_deck' | 'blog'>('carousel')
  const [images, setImages] = useState<ImageFile[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitStep, setSubmitStep] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deckPattern, setDeckPattern] = useState<string | null>(null)
  const [aiPattern, setAiPattern] = useState<string | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestionRationale, setSuggestionRationale] = useState<string | null>(null)
  const [suggestError, setSuggestError] = useState<string | null>(null)
  const [pickerVisible, setPickerVisible] = useState(false)
  const [reelTopic, setReelTopic] = useState<{
    title: string; evidence: string; score: number; userImageUrls: string[]
  } | null>(null)

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setFileError(null)
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''

    const toAdd: ImageFile[] = []
    for (const file of files) {
      if (images.length + toAdd.length >= MAX_FILES) {
        setFileError(`Max ${MAX_FILES} images`)
        break
      }
      if (!ALLOWED_TYPES.includes(file.type)) {
        setFileError(`${file.name}: only PNG, JPEG, WebP`)
        continue
      }
      if (file.size > MAX_SIZE) {
        setFileError(`${file.name}: max 10 MB`)
        continue
      }
      toAdd.push({ file, preview: URL.createObjectURL(file) })
    }
    if (toAdd.length > 0) {
      setImages(prev => [...prev, ...toAdd])
      // Auto-select Showcase when images are added so they appear in the carousel
      setDeckPattern(prev => prev ?? 'showcase')
    }
  }

  function removeImage(idx: number) {
    setImages(prev => {
      URL.revokeObjectURL(prev[idx].preview)
      return prev.filter((_, i) => i !== idx)
    })
  }

  async function handleSuggest() {
    setSuggesting(true)
    setSuggestError(null)
    try {
      const result = await api.suggestDeckPattern(prompt.trim())
      setAiPattern(result.pattern)
      setSuggestionRationale(result.rationale)
      if (!deckPattern) setDeckPattern(result.pattern)  // auto-select AI pick if nothing chosen yet
      setPickerVisible(true)
    } catch {
      setSuggestError("Couldn't suggest — pick manually")
      setPickerVisible(true)
    } finally {
      setSuggesting(false)
    }
  }

  async function handleSubmit() {
    if (!prompt.trim()) return
    setSubmitting(true)
    setError(null)
    setSubmitStep(null)

    try {
      // Blog: the typed brief is the topic. Hand off to the blog pipeline (research -> rating
      // -> your approval) — separate from the carousel orchestrator, no images needed.
      if (format === 'blog') {
        setSubmitStep('Starting blog…')
        const res = await fetch('/api/blog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: prompt.trim(), useResearch: true }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.id) throw new Error(data.error ?? 'Could not start the blog post')
        router.push(`/dashboard/blog/${data.id}`)
        return
      }

      // 1. Upload images to Cloudinary (parallel) — non-blocking; warn on failure
      let userImageUrls: string[] = []
      if (images.length > 0) {
        setSubmitStep(`Uploading ${images.length} image${images.length > 1 ? 's' : ''}…`)
        const results = await Promise.allSettled(
          images.map(({ file }) => api.uploadImage(file).then(r => r.url))
        )
        userImageUrls = results
          .filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled')
          .map(r => r.value)
        const failed = results.filter(r => r.status === 'rejected').length
        if (failed > 0) {
          setError(`${failed} image${failed > 1 ? 's' : ''} failed to upload — job will proceed without ${failed > 1 ? 'them' : 'it'}`)
        }
      }

      // 2. Research the topic — take the top-ranked Scout result
      setSubmitStep('Researching topic…')
      const { results } = await api.searchTopic(prompt.trim())
      if (!results.length) throw new Error('No research results found — try a different topic')
      const top = results[0]
      const topic = { title: top.title, evidence: top.snippet, score: 80 }

      // 3. Create job
      if (format === 'reel') {
        // Hand off to ReelStartModal — it calls promoteTopic internally with userImageUrls
        setReelTopic({ ...topic, userImageUrls })
        setSubmitting(false)
        setSubmitStep(null)
        return
      }

      if (format === 'motion_deck') {
        // Parks at Gate 1 — motionTemplateId picked later on the Motion Deck board
        setSubmitStep('Creating job…')
        await api.promoteTopic({ ...topic, format: 'motion_deck', userImageUrls })
        router.push('/dashboard')
        return
      }

      setSubmitStep('Creating job…')
      await api.promoteTopic({ ...topic, format: 'carousel', userImageUrls, deckPattern: deckPattern ?? undefined })
      router.push('/dashboard')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create job')
      setSubmitting(false)
      setSubmitStep(null)
    }
  }

  return (
    <div className="p-6 md:p-8 max-w-2xl mx-auto space-y-8 animate-fade-in">

      {/* Reel start modal */}
      {reelTopic && (
        <ReelStartModal
          topic={reelTopic}
          userImageUrls={reelTopic.userImageUrls}
          onClose={() => { setReelTopic(null); setSubmitting(false) }}
          onSuccess={() => {
            setReelTopic(null)
            router.push('/dashboard')
          }}
        />
      )}

      {/* Header */}
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400 mb-1">Create</p>
        <h1 className="text-[22px] font-black tracking-tight text-black">New Job</h1>
        <p className="text-[13px] text-zinc-400 mt-1">Skip Research + Topics. Type a brief and go.</p>
      </div>

      {/* Brief input */}
      <div className="space-y-2">
        <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 block">
          {format === 'blog' ? 'Topic' : 'Brief'}
        </label>
        <textarea
          value={prompt}
          onChange={e => {
            setPrompt(e.target.value)
            if (!e.target.value.trim()) {
              setPickerVisible(false)
              setDeckPattern(null)
              setAiPattern(null)
              setSuggestionRationale(null)
              setSuggestError(null)
            }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !submitting) handleSubmit()
          }}
          placeholder={format === 'blog'
            ? 'e.g. Why small language models are enough for most small businesses'
            : 'e.g. 5 reasons AI agents will replace manual client reporting by 2026'}
          rows={3}
          className="w-full text-[14px] bg-white border border-zinc-200 rounded-xl px-4 py-3 focus:outline-none focus:border-zinc-400 placeholder:text-zinc-300 resize-none"
          disabled={submitting}
        />
        <p className="text-[10px] text-zinc-300">⌘↵ to submit</p>
        {format !== 'motion_deck' && format !== 'blog' && prompt.trim().length >= 10 && !pickerVisible && (
          <button
            type="button"
            onClick={handleSuggest}
            disabled={suggesting || submitting}
            className="flex items-center gap-2 text-[12px] font-medium text-zinc-500 hover:text-black transition-colors disabled:opacity-40"
          >
            {suggesting
              ? <><span className="w-3 h-3 border border-zinc-400 border-t-transparent rounded-full animate-spin inline-block" /> Suggesting…</>
              : '✦ Suggest Layout'}
          </button>
        )}
        {format !== 'motion_deck' && format !== 'blog' && pickerVisible && (
          <div className="space-y-2">
            {suggestionRationale && (
              <p className="text-[11px] text-zinc-400 italic">AI: {suggestionRationale}</p>
            )}
            {suggestError && (
              <p className="text-[11px] text-red-500">{suggestError} — pick below</p>
            )}
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {DECK_PATTERNS.map(p => {
                const isSelected = deckPattern === p.id
                const isAiPick = aiPattern === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setDeckPattern(p.id)}
                    disabled={submitting}
                    className={`flex-shrink-0 flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border text-left transition-all
                      ${isSelected
                        ? 'border-black bg-black text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'}`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="text-[12px] font-bold whitespace-nowrap">{p.label}</span>
                      {isAiPick && (
                        <span className={`text-[8px] font-black tracking-wider px-1.5 py-0.5 rounded-full
                          ${isSelected ? 'bg-white/20 text-white' : 'bg-black text-white'}`}>
                          AI
                        </span>
                      )}
                    </span>
                    <span className={`text-[10px] leading-snug whitespace-nowrap ${isSelected ? 'text-white/70' : 'text-zinc-400'}`}>
                      {p.description}
                    </span>
                  </button>
                )
              })}
            </div>
            {deckPattern && (
              <p className="text-[10px] text-zinc-400">
                Layout: <span className="font-semibold text-zinc-600">{DECK_PATTERNS.find(p => p.id === deckPattern)?.label}</span>
                {' '}
                <button
                  type="button"
                  onClick={() => { setDeckPattern(null); setPickerVisible(false); setAiPattern(null); setSuggestionRationale(null) }}
                  className="text-zinc-300 hover:text-zinc-500 transition-colors"
                >
                  ✕ clear
                </button>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Format toggle */}
      <div className="space-y-2">
        <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 block">
          Format
        </label>
        <div className="flex items-center rounded-full border border-zinc-200 p-0.5 bg-white w-fit">
          {(['carousel', 'reel', 'motion_deck', 'blog'] as const).map(fmt => (
            <button
              key={fmt}
              onClick={() => setFormat(fmt)}
              disabled={submitting}
              className={`px-5 py-1.5 text-[12px] font-bold rounded-full transition-all ${
                format === fmt ? 'bg-black text-white' : 'text-zinc-400 hover:text-black'
              }`}
            >
              {fmt === 'carousel' ? 'Carousel' : fmt === 'reel' ? 'Reel' : fmt === 'motion_deck' ? 'Motion Deck' : 'Blog'}
            </button>
          ))}
        </div>
      </div>

      {/* Reference images */}
      {format !== 'blog' && <div className="space-y-3">
        <div className="flex items-center gap-2">
          <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
            Reference Images
          </label>
          <span className="text-[9px] font-medium text-zinc-300 uppercase tracking-widest">
            Optional · {images.length}/{MAX_FILES}
          </span>
        </div>

        {/* Thumbnails */}
        {images.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {images.map((img, i) => (
              <div key={i} className="relative group w-[72px] h-[72px] rounded-xl overflow-hidden border border-zinc-200 shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.preview} alt={img.file.name} className="w-full h-full object-cover" />
                <button
                  onClick={() => removeImage(i)}
                  disabled={submitting}
                  className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity disabled:hidden"
                  aria-label="Remove"
                >
                  <X size={14} className="text-white" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Add button */}
        {images.length < MAX_FILES && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={submitting}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-zinc-200 hover:border-zinc-400 text-[12px] font-medium text-zinc-400 hover:text-black transition-all disabled:opacity-40"
          >
            <ImageIcon size={13} />
            {images.length === 0
              ? 'Add reference images — PNG, JPEG, WebP · max 10 MB each'
              : `Add another (${images.length}/${MAX_FILES})`}
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          className="hidden"
          onChange={handleFileChange}
        />
        {fileError && (
          <p className="text-[11px] text-red-600 font-medium">{fileError}</p>
        )}
        <p className="text-[10px] text-zinc-300 leading-snug">
          Stored on the job for future agent use. Requires Cloudinary env vars.
        </p>
      </div>}

      {/* Error */}
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-[12px] text-red-700 leading-snug">
          {error}
        </div>
      )}

      {/* Submit */}
      <div className="flex items-center gap-3 pt-2 border-t border-zinc-100">
        <button
          onClick={handleSubmit}
          disabled={submitting || !prompt.trim()}
          className="flex items-center gap-2 px-6 py-3 bg-black text-white text-[13px] font-bold rounded-xl hover:bg-zinc-800 disabled:opacity-40 transition-colors"
        >
          {submitting
            ? <><Loader2 size={13} className="animate-spin" />{submitStep ?? 'Working…'}</>
            : <><Zap size={13} />{format === 'blog' ? 'Rate Topic' : `Create ${format === 'carousel' ? 'Carousel' : format === 'reel' ? 'Reel' : 'Motion Deck'}`} →</>
          }
        </button>
        {!submitting && (
          <p className="text-[11px] text-zinc-300">
            {images.length > 0
              ? `${images.length} image${images.length > 1 ? 's' : ''} · ${format === 'motion_deck' ? 'motion deck' : format}`
              : (format === 'motion_deck' ? 'motion deck' : format)}
          </p>
        )}
      </div>
    </div>
  )
}
