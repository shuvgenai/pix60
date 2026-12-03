'use client'

/**
 * SlotEditor — edit per-slide reel slot config.
 * Used at Gate 1 (pre-generation) and Gate 2 (post-content review).
 *
 * Guardrails:
 * - Header (slot 1) and footer (last slot) are always image.
 * - At least 1 video slot required.
 * - Only middle slides can be toggled to video.
 *
 * Upload:
 * - When jobId is provided, video slots show an "↑ Upload" button.
 * - Clicking it opens a file picker (video/mp4 only).
 * - Duration is read client-side via a hidden <video> element before upload.
 * - The clip is pushed to Cloudinary via POST /api/jobs/[id]/upload-clip.
 * - On success the slot gets source:'upload' + clipUrl — render.ts skips it (zero Seedance credits).
 * - Without jobId the upload option is hidden (Gate 1 pre-template selection).
 */

import React, { useRef, useState } from 'react'
import { ReelSlot } from '@/lib/schemas'

interface Props {
  slots: ReelSlot[]
  onChange: (slots: ReelSlot[]) => void
  /** Pass slide titles when available (Gate 2) for labels */
  slideTitles?: Record<number, string>
  /** Required to enable clip upload. Without it the upload option is hidden. */
  jobId?: string
}

function VideoIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
      <polygon points="2,1 9,5 2,9" />
    </svg>
  )
}

function ImageIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="1" y="1" width="8" height="8" rx="1" />
      <circle cx="3.5" cy="3.5" r="1" fill="currentColor" stroke="none" />
      <polyline points="1,8 3.5,5.5 5.5,7.5 7,6 9,8" />
    </svg>
  )
}

export function SlotEditor({ slots, onChange, slideTitles, jobId }: Props) {
  const isMiddle = (slot: ReelSlot) => slot.role !== 'header' && slot.role !== 'footer'

  // Shared hidden file input — activeSlideIdRef tracks which slot triggered it
  const fileInputRef = useRef<HTMLInputElement>(null)
  const activeSlideIdRef = useRef<number | null>(null)
  const [uploadState, setUploadState] = useState<Record<number, 'uploading' | 'error'>>({})
  const [uploadErrors, setUploadErrors] = useState<Record<number, string>>({})

  function toggleMedia(slideId: number) {
    const slot = slots.find(s => s.slideId === slideId)
    if (!slot || !isMiddle(slot)) return
    const updated = slots.map(s => {
      if (s.slideId !== slideId) return s
      const isVideo = s.mediaType !== 'video'
      return {
        ...s,
        mediaType: (isVideo ? 'video' : 'image') as ReelSlot['mediaType'],
        role: (isVideo ? 'video' : 'body') as ReelSlot['role'],
        audio: isVideo ? s.audio : false,
        // Reset upload fields when switching back to image
        source: isVideo ? s.source : ('generate' as const),
        uploadedVideoUrl: isVideo ? s.uploadedVideoUrl : undefined,
      }
    })
    onChange(updated)
  }

  function toggleAudio(slideId: number) {
    onChange(slots.map(s => s.slideId === slideId ? { ...s, audio: !s.audio } : s))
  }

  function setDuration(slideId: number, val: number) {
    onChange(slots.map(s => s.slideId === slideId ? { ...s, durationSec: val } : s))
  }

  function switchToGenerate(slideId: number) {
    onChange(slots.map(s => {
      if (s.slideId !== slideId) return s
      return { ...s, source: 'generate' as const, uploadedVideoUrl: undefined, clipUrl: undefined }
    }))
  }

  function openFilePicker(slideId: number) {
    activeSlideIdRef.current = slideId
    fileInputRef.current?.click()
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    const slideId = activeSlideIdRef.current
    if (!file || slideId == null || !jobId) return

    // Reset so same file can be re-selected
    e.target.value = ''

    // Client-side size guard — matches server limit
    const MAX_BYTES = 50 * 1024 * 1024
    if (file.size > MAX_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1)
      setUploadErrors(prev => ({
        ...prev,
        [slideId]: `This file can't be uploaded — max size is 50 MB. Yours is ${mb} MB. Trim or compress and try again.`,
      }))
      return
    }
    setUploadErrors(prev => { const n = { ...prev }; delete n[slideId]; return n })

    // Read duration client-side — no ffprobe needed
    const durationSec = await new Promise<number>(resolve => {
      const url = URL.createObjectURL(file)
      const vid = document.createElement('video')
      vid.preload = 'metadata'
      vid.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(Math.round(vid.duration)) }
      vid.onerror = () => { URL.revokeObjectURL(url); resolve(30) }
      vid.src = url
    })

    setUploadState(prev => ({ ...prev, [slideId]: 'uploading' }))

    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('durationSec', String(durationSec))

      const res = await fetch(`/api/jobs/${jobId}/upload-clip`, { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Upload failed')

      const clampedDuration = Math.max(10, Math.min(60, data.durationSec as number))

      const updatedSlots = slots.map(s => {
        if (s.slideId !== slideId) return s
        return {
          ...s,
          source: 'upload' as const,
          clipUrl: data.clipUrl as string,
          uploadedVideoUrl: data.clipUrl as string,
          durationSec: clampedDuration,
          videoExpiresAt: undefined,
        }
      })
      onChange(updatedSlots)
      // Persist immediately — don't wait for the user to click "Save Slots"
      await fetch(`/api/jobs/${jobId}/reel-slots`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slots: updatedSlots }),
      })

      setUploadErrors(prev => { const n = { ...prev }; delete n[slideId]; return n })
      setUploadState(prev => {
        const next = { ...prev }
        delete next[slideId]
        return next
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed — try again'
      console.error('[SlotEditor] Upload failed:', err)
      setUploadErrors(prev => ({ ...prev, [slideId]: msg }))
      setUploadState(prev => ({ ...prev, [slideId]: 'error' }))
    }
  }

  const videoCount = slots.filter(s => s.mediaType === 'video').length

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between mb-1">
        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Slot layout</p>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
          videoCount === 0 ? 'bg-red-100 text-red-500' : 'bg-zinc-100 text-zinc-500'
        }`}>
          {videoCount} video clip{videoCount !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Shared hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={handleFileSelected}
      />

      {slots.map((slot, i) => {
        const locked = !isMiddle(slot)
        const isVideo = slot.mediaType === 'video'
        const isUpload = slot.source === 'upload'
        const uploadStatus = uploadState[slot.slideId]
        const label = slideTitles?.[slot.slideId]
          ?? (slot.role === 'header' ? 'Cover' : slot.role === 'footer' ? 'CTA' : `Slide ${i + 1}`)
        // Upload slots may go to 60s; generate slots stay at 30s
        const maxDuration = isUpload ? 60 : 30

        return (
          <div
            key={slot.slideId}
            className={`flex items-center gap-2 rounded-xl border p-3 ${
              isVideo ? 'border-black bg-zinc-50' : 'border-zinc-100'
            }`}
          >
            {/* Slide number */}
            <div className={`w-5 h-5 rounded-lg flex items-center justify-center text-[9px] font-black shrink-0 ${
              isVideo ? 'bg-black text-white' : 'bg-zinc-100 text-zinc-400'
            }`}>{i + 1}</div>

            {/* Label + upload error */}
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold text-black truncate">{label}</p>
              {locked && (
                <p className="text-[9px] text-zinc-300 uppercase tracking-widest">
                  {slot.role === 'header' ? 'Cover — always image' : 'Footer — always image'}
                </p>
              )}
              {isVideo && isUpload && !slot.clipUrl && !uploadErrors[slot.slideId] && uploadStatus !== 'error' && (
                <p className="text-[10px] text-amber-600 font-medium leading-tight">
                  No clip yet — click &ldquo;↑ Clip&rdquo; to upload
                </p>
              )}
              {(uploadErrors[slot.slideId] || uploadStatus === 'error') && (
                <p className="text-[11px] text-red-500 leading-tight">
                  {uploadErrors[slot.slideId] ?? 'Upload failed — try again'}
                </p>
              )}
            </div>

            {/* Image / video toggle */}
            <button
              onClick={() => toggleMedia(slot.slideId)}
              disabled={locked}
              title={locked ? 'Cannot change cover/footer' : (isVideo ? 'Switch to image' : 'Switch to video')}
              className={`flex items-center gap-1 text-[10px] font-bold px-2.5 py-1.5 rounded-lg border transition-all ${
                locked
                  ? 'border-zinc-100 text-zinc-300 cursor-not-allowed'
                  : isVideo
                    ? 'border-black bg-black text-white hover:bg-zinc-800'
                    : 'border-zinc-200 text-zinc-500 hover:border-zinc-400'
              }`}
            >
              {isVideo ? <VideoIcon /> : <ImageIcon />}
              {isVideo ? 'Video' : 'Image'}
            </button>

            {/* Upload controls — video slots only, requires jobId */}
            {isVideo && jobId && (
              isUpload ? (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openFilePicker(slot.slideId)}
                    disabled={uploadStatus === 'uploading'}
                    title={slot.clipUrl ? 'Replace uploaded clip' : 'Upload MP4 clip'}
                    className="text-[9px] font-bold px-2 py-1.5 rounded-lg border border-black bg-black text-white hover:bg-zinc-800 transition-all disabled:opacity-50"
                  >
                    {uploadStatus === 'uploading' ? '…' : '↑ Clip'}
                  </button>
                  <button
                    onClick={() => switchToGenerate(slot.slideId)}
                    title="Switch back to AI generation"
                    className="text-[9px] font-bold px-2 py-1.5 rounded-lg border border-zinc-200 text-zinc-500 hover:border-zinc-400 transition-all"
                  >
                    AI
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => { openFilePicker(slot.slideId) }}
                  title="Upload MP4/MOV · up to 50 MB · 30, 45 or 60 seconds"
                  className="text-[9px] font-bold px-2 py-1.5 rounded-lg border border-zinc-200 text-zinc-500 hover:border-zinc-400 transition-all"
                >
                  ↑ Upload
                </button>
              )
            )}

            {/* Audio toggle — video only */}
            {isVideo && (
              <button
                onClick={() => toggleAudio(slot.slideId)}
                title={slot.audio ? 'Audio on — click to mute' : 'Audio off — click to enable'}
                className={`text-[9px] font-bold px-2 py-1.5 rounded-lg border transition-all ${
                  slot.audio
                    ? 'border-black bg-black text-white'
                    : 'border-zinc-200 text-zinc-400 hover:border-zinc-400'
                }`}
              >
                {slot.audio ? '♪ On' : '♪ Off'}
              </button>
            )}

            {/* Duration — video only */}
            {isVideo && (
              <div className="flex items-center gap-1">
                <input
                  type="range"
                  min={10}
                  max={maxDuration}
                  step={5}
                  value={Math.min(slot.durationSec, maxDuration)}
                  onChange={e => setDuration(slot.slideId, Number(e.target.value))}
                  className="w-16 accent-black"
                />
                <span className="text-[10px] font-mono text-zinc-500 w-7 text-right">{slot.durationSec}s</span>
              </div>
            )}
          </div>
        )
      })}

      {videoCount === 0 && (
        <p className="text-[11px] text-red-500 font-medium">At least one video slide required.</p>
      )}
    </div>
  )
}
