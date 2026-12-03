'use client'

import { useState } from 'react'
import {
  Download, Upload, RefreshCw, ExternalLink,
  AlertTriangle, Loader2, CheckCircle2,
} from 'lucide-react'
import type { Job } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import { SafetyPanel } from './SafetyPanel'

function InstagramIcon({ size = 10, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" className={className}>
      <path d="M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 2.16c3.203 0 3.585.016 4.85.071 1.17.055 1.805.249 2.227.415.562.217.96.477 1.382.896.419.42.679.819.896 1.381.164.422.36 1.057.413 2.227.057 1.266.07 1.646.07 4.85s-.015 3.585-.074 4.85c-.061 1.17-.256 1.805-.421 2.227-.224.562-.479.96-.899 1.382-.419.419-.824.679-1.38.896-.42.164-1.065.36-2.235.413-1.274.057-1.649.07-4.859.07-3.211 0-3.586-.015-4.859-.074-1.171-.061-1.816-.256-2.236-.421-.569-.224-.96-.479-1.379-.899-.421-.419-.69-.824-.9-1.38-.165-.42-.359-1.065-.42-2.235-.045-1.26-.061-1.649-.061-4.844 0-3.196.016-3.586.061-4.861.061-1.17.255-1.814.42-2.234.21-.57.479-.96.9-1.381.419-.419.81-.689 1.379-.898.42-.166 1.051-.36 2.221-.421 1.275-.045 1.65-.06 4.859-.06l.045.03zm0 3.678c-3.405 0-6.162 2.76-6.162 6.162 0 3.405 2.76 6.162 6.162 6.162 3.405 0 6.162-2.76 6.162-6.162 0-3.405-2.76-6.162-6.162-6.162zM12 16c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z" />
    </svg>
  )
}

interface Props {
  job: Job
  /** Caller must call api.rerunStage(jobId, 10) and refetch. */
  onPublish: () => Promise<void>
  publishBusy: boolean
  /** Pass job.error (or local caught error) when publish has failed. */
  publishError?: string | null
  /** LinkedIn publish action + busy flag. */
  onPublishLinkedIn: () => Promise<void>
  publishLinkedInBusy: boolean
  /** compact=true: icon+label row for header. compact=false (default): stacked card rows. */
  compact?: boolean
}

export function DeckActions({ job, onPublish, publishBusy, publishError, onPublishLinkedIn, publishLinkedInBusy, compact = false }: Props) {
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  const rawResult = job.publishResult
  const published = rawResult && !isPublishResultBlocked(rawResult) && !rawResult.simulated ? rawResult : null
  const isRealPublish = !!published

  async function handleDownload() {
    setDownloading(true)
    setDownloadError(null)
    try {
      const res = await fetch(`/api/jobs/${job.id}/download`)
      if (!res.ok) throw new Error(`Download failed (${res.status})`)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(job.topic ?? job.id).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.zip`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (e) {
      setDownloadError(e instanceof Error ? e.message : 'Download failed')
    } finally {
      setDownloading(false)
    }
  }

  async function handleRepublish() {
    if (!confirm('This posts a new copy to Instagram; the original stays live. Continue?')) return
    await onPublish()
  }

  // ── Compact row (header bar) ───────────────────────────────────────────────

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <SafetyPanel job={job} compact />
        <button
          onClick={handleDownload}
          disabled={downloading}
          title="Download slides + caption (.zip)"
          className="flex items-center gap-1.5 text-[11px] font-semibold border border-black/10 bg-white rounded-lg px-3 py-1.5 hover:border-black/25 transition-colors text-[#1D1D1F] disabled:opacity-50"
        >
          {downloading
            ? <Loader2 size={10} className="animate-spin" />
            : <Download size={10} strokeWidth={2.5} />}
          Download
        </button>

        {isRealPublish ? (
          <>
            {published!.postUrl && (
              <a
                href={published!.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-[11px] font-semibold border border-black/10 bg-white rounded-lg px-3 py-1.5 hover:border-black/25 transition-colors text-[#1D1D1F]"
              >
                <ExternalLink size={10} strokeWidth={2.5} />
                View post
              </a>
            )}
            <button
              onClick={handleRepublish}
              disabled={publishBusy}
              title="Posts a new copy — original stays live"
              className="flex items-center gap-1.5 text-[11px] font-bold bg-[#1D1D1F] text-white rounded-lg px-3 py-1.5 hover:bg-black transition-colors disabled:opacity-50"
            >
              {publishBusy
                ? <Loader2 size={10} className="animate-spin" />
                : <RefreshCw size={10} strokeWidth={2.5} />}
              {publishBusy ? 'Posting…' : 'Repost'}
            </button>
          </>
        ) : (
          <button
            onClick={onPublish}
            disabled={publishBusy}
            className="flex items-center gap-1.5 text-[11px] font-bold bg-[#1D1D1F] text-white rounded-lg px-3 py-1.5 hover:bg-black transition-colors disabled:opacity-50"
          >
            {publishBusy
              ? <Loader2 size={10} className="animate-spin" />
              : <InstagramIcon size={10} />}
            {publishBusy ? 'Publishing…' : 'Publish'}
          </button>
        )}

        {/* LinkedIn */}
        {job.linkedInResult ? (
          <a
            href={job.linkedInResult.postUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-[11px] font-semibold border border-black/10 bg-white rounded-lg px-3 py-1.5 hover:border-black/25 transition-colors text-[#0A66C2]"
          >
            <ExternalLink size={10} strokeWidth={2.5} />
            LinkedIn post
          </a>
        ) : (
          <button
            onClick={onPublishLinkedIn}
            disabled={publishLinkedInBusy}
            title={job.linkedInError ?? undefined}
            className={`flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50 ${
              job.linkedInError
                ? 'bg-red-50 text-red-600 border border-red-200 hover:bg-red-100'
                : 'bg-[#0A66C2] text-white hover:bg-[#004182]'
            }`}
          >
            {publishLinkedInBusy
              ? <Loader2 size={10} className="animate-spin" />
              : job.linkedInError
              ? <AlertTriangle size={10} strokeWidth={2.5} />
              : <Upload size={10} strokeWidth={2.5} />}
            {publishLinkedInBusy ? 'Posting…' : job.linkedInError ? 'Retry LinkedIn' : 'Post to LinkedIn'}
          </button>
        )}
      </div>
    )
  }

  // ── Full stacked layout (drawer / right panel) ─────────────────────────────

  return (
    <div className="space-y-2.5">

      {/* Download */}
      <div>
        <button
          onClick={handleDownload}
          disabled={downloading}
          className="w-full flex items-center gap-3 text-left rounded-xl border border-zinc-200 px-4 py-3 hover:border-zinc-400 transition-colors disabled:opacity-50 group"
        >
          <div className="w-8 h-8 rounded-lg bg-zinc-100 group-hover:bg-zinc-200 flex items-center justify-center transition-colors shrink-0">
            {downloading
              ? <Loader2 size={14} className="animate-spin text-zinc-500" />
              : <Download size={14} className="text-zinc-600" strokeWidth={2} />}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-black">{downloading ? 'Downloading…' : 'Download'}</p>
            <p className="text-[11px] text-zinc-400">Slides + caption + content (.zip)</p>
          </div>
        </button>
        {downloadError && (
          <p className="text-[11px] text-red-500 mt-1 px-1">{downloadError}</p>
        )}
      </div>

      <SafetyPanel job={job} />

      {/* Publish — state-aware */}
      {isRealPublish ? (
        // Published
        <div className="space-y-2">
          <div className="rounded-xl border border-zinc-100 bg-zinc-50 px-4 py-3 flex items-start gap-3">
            <CheckCircle2 size={15} className="text-black shrink-0 mt-0.5" strokeWidth={2.5} />
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-black">Posted to Instagram</p>
              <p className="text-[11px] text-zinc-400">{new Date(published!.publishedAt).toLocaleString()}</p>
              {published!.postUrl && (
                <a
                  href={published!.postUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[12px] font-semibold text-black underline hover:text-zinc-600 mt-0.5"
                >
                  View post <ExternalLink size={11} />
                </a>
              )}
            </div>
          </div>

          <button
            onClick={handleRepublish}
            disabled={publishBusy}
            className="w-full flex items-center gap-3 text-left rounded-xl border border-zinc-200 px-4 py-3 hover:border-zinc-400 transition-colors disabled:opacity-50 group"
          >
            <div className="w-8 h-8 rounded-lg bg-zinc-100 group-hover:bg-zinc-200 flex items-center justify-center transition-colors shrink-0">
              {publishBusy
                ? <Loader2 size={14} className="animate-spin text-zinc-500" />
                : <RefreshCw size={14} className="text-zinc-600" strokeWidth={2} />}
            </div>
            <div>
              <p className="text-[13px] font-bold text-black">{publishBusy ? 'Posting…' : 'Repost to Instagram'}</p>
              <p className="text-[11px] text-zinc-400">Creates a new post — original stays live</p>
            </div>
          </button>
        </div>
      ) : publishError ? (
        // Failed
        <div className="space-y-2">
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-3">
            <AlertTriangle size={15} className="text-red-500 shrink-0 mt-0.5" strokeWidth={2.5} />
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-red-600">Publish failed</p>
              <p className="text-[11px] text-red-500 font-mono break-all leading-relaxed">{publishError}</p>
            </div>
          </div>
          <button
            onClick={onPublish}
            disabled={publishBusy}
            className="w-full flex items-center gap-3 text-left rounded-xl border border-zinc-200 px-4 py-3 hover:border-zinc-400 transition-colors disabled:opacity-50 group"
          >
            <div className="w-8 h-8 rounded-lg bg-zinc-100 group-hover:bg-zinc-200 flex items-center justify-center transition-colors shrink-0">
              {publishBusy
                ? <Loader2 size={14} className="animate-spin text-zinc-500" />
                : <RefreshCw size={14} className="text-zinc-600" strokeWidth={2} />}
            </div>
            <div>
              <p className="text-[13px] font-bold text-black">{publishBusy ? 'Retrying…' : 'Retry publish'}</p>
            </div>
          </button>
        </div>
      ) : (
        // Not yet published (or simulated — treat as unpublished)
        <button
          onClick={onPublish}
          disabled={publishBusy}
          className="w-full flex items-center gap-3 text-left rounded-xl border border-zinc-200 px-4 py-3 hover:border-black transition-colors disabled:opacity-50 group"
        >
          <div className="w-8 h-8 rounded-lg bg-zinc-100 group-hover:bg-black flex items-center justify-center transition-colors shrink-0">
            {publishBusy
              ? <Loader2 size={14} className="animate-spin text-zinc-500 group-hover:text-white" />
              : <InstagramIcon size={14} className="text-zinc-600 group-hover:text-white transition-colors" />}
          </div>
          <div>
            <p className="text-[13px] font-bold text-black">{publishBusy ? 'Publishing…' : 'Publish to Instagram'}</p>
            <p className="text-[11px] text-zinc-400">Converts slides to JPEG, uploads, and posts</p>
          </div>
        </button>
      )}

      {/* LinkedIn */}
      {job.linkedInResult ? (
        <div className="rounded-xl border border-zinc-100 bg-zinc-50 px-4 py-3 flex items-start gap-3">
          <CheckCircle2 size={15} className="text-[#0A66C2] shrink-0 mt-0.5" strokeWidth={2.5} />
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-black">Posted to LinkedIn</p>
            <p className="text-[11px] text-zinc-400">{new Date(job.linkedInResult.publishedAt).toLocaleString()}</p>
            {job.linkedInResult.postUrl && (
              <a
                href={job.linkedInResult.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[12px] font-semibold text-[#0A66C2] underline hover:text-[#004182] mt-0.5"
              >
                View post <ExternalLink size={11} />
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {job.linkedInError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-3">
              <AlertTriangle size={15} className="text-red-500 shrink-0 mt-0.5" strokeWidth={2.5} />
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-red-600">LinkedIn publish failed</p>
                <p className="text-[11px] text-red-500 font-mono break-all leading-relaxed">{job.linkedInError}</p>
              </div>
            </div>
          )}
          <button
            onClick={onPublishLinkedIn}
            disabled={publishLinkedInBusy}
            className="w-full flex items-center gap-3 text-left rounded-xl border border-zinc-200 px-4 py-3 hover:border-[#0A66C2] transition-colors disabled:opacity-50 group"
          >
            <div className="w-8 h-8 rounded-lg bg-zinc-100 group-hover:bg-[#0A66C2] flex items-center justify-center transition-colors shrink-0">
              {publishLinkedInBusy
                ? <Loader2 size={14} className="animate-spin text-zinc-500 group-hover:text-white" />
                : <Upload size={14} className="text-zinc-600 group-hover:text-white transition-colors" strokeWidth={2} />}
            </div>
            <div>
              <p className="text-[13px] font-bold text-black">
                {publishLinkedInBusy ? 'Posting…' : job.linkedInError ? 'Retry LinkedIn publish' : 'Post to LinkedIn'}
              </p>
              <p className="text-[11px] text-zinc-400">Uploads slides as native multi-image post</p>
            </div>
          </button>
        </div>
      )}
    </div>
  )
}
