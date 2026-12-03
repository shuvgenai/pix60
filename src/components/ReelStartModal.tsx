'use client'

/**
 * ReelStartModal — 3-step modal shown before any reel job is created.
 *
 * Step 1: method   — Generate with AI vs Create Manually
 * Step 2: template — pick layout via ReelTemplatePicker
 * Step 3 (AI):     review summary → "Generate Reel →" → promoteTopic
 * Step 3 (manual): upload MP4 + duration → "Create Reel →"
 *                  → promoteTopic (slots pre-tagged source:'upload')
 *                  → upload-clip route
 *                  → saveReelSlots to write clipUrl back
 *
 * Partial-failure handling (manual):
 *   If promoteTopic succeeds but upload fails, the modal stays open and shows
 *   an amber warning: "Reel created — go to the edit page to upload your clip."
 *   The job is fully intact; only the pre-upload convenience failed.
 *   User clicks "Go to Reel tab →" which calls onSuccess() to close + refetch.
 */

import React, { useState, useRef } from 'react'
import { ReelTemplatePicker } from '@/components/ReelTemplatePicker'
import { api } from '@/lib/api-client'
import type { ReelTemplate, ReelSlot } from '@/lib/schemas'

interface Props {
  topic: { title: string; evidence: string; score: number }
  userImageUrls?: string[]
  onClose: () => void
  /** Called after successful job creation (and clip upload if manual). Parent refreshes + closes modal. */
  onSuccess: () => void
}

type Method = 'ai' | 'manual'
type UploadDuration = 30 | 45 | 60

export function ReelStartModal({ topic, userImageUrls, onClose, onSuccess }: Props) {
  const [step, setStep]                     = useState<1 | 2 | 3>(1)
  const [method, setMethod]                 = useState<Method>('ai')
  const [template, setTemplate]             = useState<ReelTemplate | null>(null)
  const [slots, setSlots]                   = useState<ReelSlot[]>([])
  const [uploadFile, setUploadFile]         = useState<File | null>(null)
  const [uploadDuration, setUploadDuration] = useState<UploadDuration>(30)
  const [submitting, setSubmitting]         = useState(false)
  const [submitError, setSubmitError]       = useState<string | null>(null)
  const [fileError, setFileError]           = useState<string | null>(null)
  // Tracks a partially-created job (promoteTopic succeeded, upload failed)
  const [partialJobId, setPartialJobId]     = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handleSelectTemplate(t: ReelTemplate, s: ReelSlot[]) {
    setTemplate(t)
    setSlots(s)
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null
    e.target.value = ''
    if (!f) return
    // Client-side size guard — matches server limit
    const MAX_BYTES = 50 * 1024 * 1024
    if (f.size > MAX_BYTES) {
      const mb = (f.size / (1024 * 1024)).toFixed(1)
      setFileError(`This file can't be uploaded — max size is 50 MB. Yours is ${mb} MB. Trim or compress and try again.`)
      setUploadFile(null)
      return
    }
    setFileError(null)
    setUploadFile(f)
  }

  function goBack() {
    if (step > 1) setStep((step - 1) as 1 | 2 | 3)
  }

  function goNext() {
    if (step < 3) { setStep((step + 1) as 2 | 3); return }
    handleSubmit()
  }

  async function handleSubmit() {
    if (!template) return
    setSubmitting(true)
    setSubmitError(null)

    // Local variable — state update for partialJobId won't be visible in same call
    let createdJobId: string | null = null

    try {
      if (method === 'ai') {
        await api.promoteTopic({ ...topic, format: 'reel', reelTemplate: template, reelSlots: slots, userImageUrls })
        onSuccess()
        return
      }

      // ── Manual path ──────────────────────────────────────────────────────────

      // Tag all video slots as upload-sourced before creation
      const manualSlots: ReelSlot[] = slots.map(s =>
        s.mediaType === 'video' ? { ...s, source: 'upload' as const } : s
      )

      // 1. Create job (parked at Gate 1 with pre-built slots)
      const { jobId } = await api.promoteTopic({
        ...topic,
        format: 'reel',
        reelTemplate: template,
        reelSlots: manualSlots,
        userImageUrls,
      })
      createdJobId = jobId
      setPartialJobId(jobId)

      if (!uploadFile) {
        // No file — job created with source:'upload' slots; user uploads on edit page
        onSuccess()
        return
      }

      // 2. Push clip to Cloudinary
      const { clipUrl, durationSec: detectedDuration } = await api.uploadClip(jobId, uploadFile, uploadDuration)

      // 3. Write clipUrl back to the video slot(s)
      const videoSlideIds = new Set(manualSlots.filter(s => s.mediaType === 'video').map(s => s.slideId))
      const updatedSlots = manualSlots.map(s =>
        videoSlideIds.has(s.slideId)
          ? { ...s, clipUrl, uploadedVideoUrl: clipUrl, durationSec: Math.max(10, Math.min(60, detectedDuration)) }
          : s
      )
      await api.saveReelSlots(jobId, updatedSlots)

      onSuccess()

    } catch (err) {
      // AbortSignal.timeout fires as a DOMException with name 'TimeoutError'
      const isTimeout = err instanceof DOMException &&
        (err.name === 'TimeoutError' || err.name === 'AbortError')
      const rawMsg = err instanceof Error ? err.message : String(err)
      const msg = isTimeout
        ? 'Upload timed out — check your connection or try a smaller clip.'
        : rawMsg
      if (createdJobId) {
        // Job exists — only upload/save step failed
        setSubmitError(
          `Upload failed: ${msg} Your reel was created — open the edit page to upload your clip there.`
        )
      } else {
        setSubmitError(msg)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const videoCount = slots.filter(s => s.mediaType === 'video').length
  const canProceed = step === 2 ? !!template : true
  const isLastStep = step === 3
  const nextLabel  = submitting ? 'Starting…'
    : !isLastStep ? 'Continue'
    : method === 'ai' ? 'Generate Reel →'
    : 'Create Reel →'

  const eyebrow =
    step === 1 ? 'New Reel'
    : step === 2 ? 'New Reel · Template'
    : method === 'ai' ? 'New Reel · Review'
    : 'New Reel · Upload'

  const heading =
    step === 1 ? 'How do you want to build this reel?'
    : step === 2 ? 'Pick a layout'
    : method === 'ai' ? 'Generate with AI'
    : 'Add your video'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-zinc-400">{eyebrow}</p>
            <h2 className="text-[18px] font-black tracking-tight mt-1 leading-snug">{heading}</h2>
            <p className="text-[12px] text-zinc-400 mt-1 leading-snug line-clamp-1">{topic.title}</p>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-400 shrink-0 ml-3 mt-0.5 transition-colors text-[13px]"
            aria-label="Close"
          >✕</button>
        </div>

        {/* Step dots */}
        <div className="flex gap-1.5 px-6 mt-4">
          {([1, 2, 3] as const).map(n => (
            <div key={n} className={`h-[3px] flex-1 rounded-full transition-colors ${step >= n ? 'bg-black' : 'bg-zinc-200'}`} />
          ))}
        </div>

        {/* Body */}
        <div className="px-6 py-5">

          {/* ── Step 1: Method choice ─────────────────────────────────────────── */}
          {step === 1 && (
            <div className="space-y-2.5">
              <button
                onClick={() => setMethod('ai')}
                className={`w-full text-left rounded-xl border-[1.5px] p-4 flex gap-3 items-start transition-all ${
                  method === 'ai'
                    ? 'border-black bg-zinc-50 shadow-[0_0_0_3px_rgba(0,0,0,0.05)]'
                    : 'border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-black flex items-center justify-center text-white text-[18px] shrink-0">✦</div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13.5px] font-black">Generate with AI</span>
                    <span className="text-[9px] font-black uppercase tracking-[0.04em] px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">Uses credits</span>
                  </div>
                  <p className="text-[12px] text-zinc-500 mt-1 leading-snug">PIX60 writes the script and generates clips via Seedance. Stay here and approve.</p>
                  <p className="text-[11px] text-zinc-400 mt-1.5">⚡ Fastest · clips auto-created from your topic</p>
                </div>
              </button>

              <button
                onClick={() => setMethod('manual')}
                className={`w-full text-left rounded-xl border-[1.5px] p-4 flex gap-3 items-start transition-all ${
                  method === 'manual'
                    ? 'border-black bg-zinc-50 shadow-[0_0_0_3px_rgba(0,0,0,0.05)]'
                    : 'border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-zinc-100 flex items-center justify-center text-black text-[18px] shrink-0">↑</div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13.5px] font-black">Create manually</span>
                    <span className="text-[9px] font-black uppercase tracking-[0.04em] px-2 py-0.5 rounded-full bg-green-100 text-green-700">Free · no credits</span>
                  </div>
                  <p className="text-[12px] text-zinc-500 mt-1 leading-snug">Upload your own 30 / 45 / 60-second video. AI builds the slides around it.</p>
                  <p className="text-[11px] text-zinc-400 mt-1.5">🎬 Use footage you already have · zero render cost</p>
                </div>
              </button>
            </div>
          )}

          {/* ── Step 2: Template ──────────────────────────────────────────────── */}
          {step === 2 && (
            <ReelTemplatePicker
              selected={template}
              onSelect={handleSelectTemplate}
              slideCount={6}
            />
          )}

          {/* ── Step 3 (AI): Review ───────────────────────────────────────────── */}
          {step === 3 && method === 'ai' && (
            <div className="space-y-3">
              <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-4 space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400">Summary</p>
                <p className="text-[13px] font-semibold text-black leading-snug">{topic.title}</p>
                <div className="flex items-center gap-3 pt-0.5 flex-wrap">
                  <span className="text-[11px] text-zinc-500">
                    Template: <span className="font-bold text-black capitalize">{template}</span>
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {videoCount} clip{videoCount !== 1 ? 's' : ''} · AI-generated
                  </span>
                </div>
              </div>
              <p className="text-[12px] text-zinc-400 leading-snug">
                PIX60 writes the video scripts and calls Seedance to render each clip. The job appears on the Reel tab while it processes.
              </p>
            </div>
          )}

          {/* ── Step 3 (Manual): Upload ───────────────────────────────────────── */}
          {step === 3 && method === 'manual' && (
            <div className="space-y-3">
              <div className="rounded-xl bg-zinc-50 border border-zinc-100 px-4 py-3 text-[12px] text-zinc-500 leading-snug">
                AI placed your video on the best slide for the{' '}
                <span className="font-bold text-black capitalize">{template}</span> template.
                Upload below — <span className="font-bold text-black">no credits used</span>.
              </div>

              {/* Dropzone */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`w-full rounded-xl border-2 border-dashed py-7 text-center transition-all ${
                  uploadFile
                    ? 'border-green-400 bg-green-50'
                    : 'border-zinc-200 hover:border-zinc-400 hover:bg-zinc-50'
                }`}
              >
                <div className="text-[26px] mb-1.5">{uploadFile ? '✓' : '↑'}</div>
                <p className="text-[13px] font-bold text-black">
                  {uploadFile ? uploadFile.name : 'Drop your MP4 or click to upload'}
                </p>
                <p className="text-[11px] text-zinc-400 mt-1">
                  {uploadFile
                    ? `Ready · ${(uploadFile.size / (1024 * 1024)).toFixed(1)} MB`
                    : 'MP4/MOV · up to 50 MB · 30, 45 or 60 seconds'}
                </p>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={handleFileChange}
              />

              {fileError && (
                <p className="text-[11px] text-red-600 leading-snug">{fileError}</p>
              )}

              {/* Duration chips */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-2">Clip duration</p>
                <div className="flex gap-2">
                  {([30, 45, 60] as UploadDuration[]).map(d => (
                    <button
                      key={d}
                      onClick={() => setUploadDuration(d)}
                      className={`flex-1 rounded-xl border-[1.5px] py-2.5 text-[12px] font-bold transition-all ${
                        uploadDuration === d
                          ? 'border-black bg-black text-white'
                          : 'border-zinc-200 text-zinc-600 hover:border-zinc-400'
                      }`}
                    >
                      {d}s
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-zinc-400 mt-1.5">No file yet? Skip — upload on the reel edit page later.</p>
              </div>
            </div>
          )}

          {/* ── Upload progress banner ─────────────────────────────────────────── */}
          {partialJobId && submitting && (
            <div className="mt-3 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[12px] leading-snug text-zinc-600">
              Uploading to storage — this can take up to a minute…
            </div>
          )}

          {/* ── Error / partial-failure banner ────────────────────────────────── */}
          {submitError && (
            <div className={`mt-3 rounded-xl border px-4 py-3 text-[12px] leading-snug ${
              partialJobId
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}>
              {submitError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className={`flex gap-2 px-6 pb-6 border-t border-zinc-100 pt-4 ${step === 1 ? 'justify-end' : ''}`}>
          {step > 1 && !partialJobId && (
            <button
              onClick={goBack}
              disabled={submitting}
              className="text-[13px] font-bold px-4 py-2.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-black transition-colors disabled:opacity-40"
            >
              Back
            </button>
          )}
          <button
            onClick={partialJobId ? onSuccess : goNext}
            disabled={!canProceed || submitting}
            className="flex-1 text-[13.5px] font-black py-2.5 rounded-xl bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-40"
          >
            {partialJobId
              ? (submitting ? 'Uploading…' : 'Go to Reel tab →')
              : nextLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
