'use client'

import React, { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, Pencil, Download, Upload, RefreshCw, Loader2, Trash2, Images, Clock } from 'lucide-react'
import type { Job } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import { api } from '@/lib/api-client'
import { SchedulePublishModal } from '@/components/SchedulePublishModal'

type ActionMsg = { text: string; type: 'success' | 'error' | 'warn' }

async function pollJobUntilDone(jobId: string): Promise<Job> {
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 1500))
    try {
      const { job } = await api.getJob(jobId)
      if (job.status !== 'running') return job
    } catch { /* ignore transient */ }
  }
  throw new Error('Timed out — check server logs')
}

export function CardActions({ job, onRefetch }: { job: Job; onRefetch: () => Promise<void> }) {
  const router = useRouter()
  const [downloading, setDownloading] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [forking, setForking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [msg, setMsg] = useState<ActionMsg | null>(null)
  const isRealPublish = !!(job.publishResult && !isPublishResultBlocked(job.publishResult) && !job.publishResult.simulated)
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const canSchedulePublish = job.status === 'awaiting_approval' && job.currentGate === 4
  const isScheduled = !!job.scheduledPublishAt

  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(null), 5000)
    return () => clearTimeout(t)
  }, [msg])

  async function handleDownload(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    setDownloading(true)
    try {
      const res = await fetch(`/api/jobs/${job.id}/download`)
      if (!res.ok) throw new Error(`Server error ${res.status}`)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(job.topic ?? job.id).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.zip`
      document.body.appendChild(a); a.click(); document.body.removeChild(a)
      URL.revokeObjectURL(url)
      setMsg({ text: 'Downloaded ✓', type: 'success' })
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Download failed', type: 'error' })
    } finally { setDownloading(false) }
  }

  async function handlePublish(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    if (isRealPublish && !confirm('This posts a new copy to Instagram; the original stays live. Continue?')) return
    setPublishing(true)
    setMsg(null)
    try {
      await api.rerunStage(job.id, 10)
      const done = await pollJobUntilDone(job.id)
      await onRefetch()
      if (done.publishResult && isPublishResultBlocked(done.publishResult)) {
        setMsg({ text: 'Upgrade to publish — this deck could be live on Instagram in one click.', type: 'warn' })
      } else if (done.publishResult && !done.publishResult.simulated) {
        setMsg({ text: 'Posted to Instagram ✓', type: 'success' })
      } else if (done.publishResult?.simulated) {
        setMsg({ text: 'Simulated — META creds not active', type: 'warn' })
      } else {
        setMsg({ text: done.error ?? 'Publish failed', type: 'error' })
      }
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Publish failed', type: 'error' })
    } finally { setPublishing(false) }
  }

  async function handleForkCarousel(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    setForking(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/jobs/${job.id}/fork-carousel`, { method: 'POST' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`)
      setMsg({ text: 'Carousel started ✓', type: 'success' })
      await onRefetch()
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Fork failed', type: 'error' })
    } finally {
      setForking(false)
    }
  }

  async function handleDelete(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    if (!window.confirm(`Delete "${job.topic ?? job.id}"? This removes the folder from disk and cannot be undone.`)) return
    setDeleting(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/jobs/${job.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? `Server error ${res.status}`)
      }
      await onRefetch()
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Delete failed', type: 'error' })
      setDeleting(false)
    }
  }

  const msgCls = msg?.type === 'success' ? 'text-green-700 bg-green-50 border-green-200' :
                 msg?.type === 'warn'    ? 'text-amber-700 bg-amber-50 border-amber-200' :
                                          'text-red-700 bg-red-50 border-red-200'

  const viewPath = job.format === 'reel' ? `/dashboard/reel/${job.id}`
    : job.format === 'motion_deck' ? `/dashboard/motion-deck/${job.id}`
    : `/dashboard/carousel/${job.id}`
  const editPath = job.format === 'reel' ? `/dashboard/reel/${job.id}/edit`
    : job.format === 'motion_deck' ? `/dashboard/motion-deck/${job.id}/edit`
    : `/dashboard/carousel/${job.id}`

  return (
    <div onClick={e => { e.preventDefault(); e.stopPropagation() }} className="shrink-0">
      <div className="flex items-center gap-1 justify-end">
        {/* View */}
        <button
          onClick={e => { e.preventDefault(); e.stopPropagation(); router.push(viewPath) }}
          title="View deck"
          className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center transition-colors"
        >
          <Eye size={11} className="text-zinc-500" strokeWidth={2.5} />
        </button>
        {/* Edit */}
        <button
          onClick={e => { e.preventDefault(); e.stopPropagation(); router.push(editPath) }}
          title="Edit deck"
          className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center transition-colors"
        >
          <Pencil size={11} className="text-zinc-500" strokeWidth={2.5} />
        </button>
        {/* Download */}
        <button
          onClick={handleDownload}
          disabled={downloading}
          title="Download slides + caption (.zip)"
          className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center transition-colors disabled:opacity-50"
        >
          {downloading
            ? <Loader2 size={11} className="animate-spin text-zinc-500" />
            : <Download size={11} className="text-zinc-500" strokeWidth={2.5} />}
        </button>
        {/* Publish */}
        <button
          onClick={handlePublish}
          disabled={publishing}
          title={isRealPublish ? 'Repost to Instagram (new copy, original stays live)' : 'Publish to Instagram'}
          className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-900 flex items-center justify-center transition-colors disabled:opacity-50 group"
        >
          {publishing
            ? <Loader2 size={11} className="animate-spin text-zinc-500" />
            : isRealPublish
            ? <RefreshCw size={11} className="text-zinc-500 group-hover:text-white" strokeWidth={2.5} />
            : <Upload size={11} className="text-zinc-500 group-hover:text-white" strokeWidth={2.5} />}
        </button>
        {/* Schedule Publish — QA/Approve stage only */}
        {canSchedulePublish && (
          <button
            onClick={e => { e.preventDefault(); e.stopPropagation(); setShowScheduleModal(true) }}
            title={isScheduled
              ? `Scheduled for ${new Date(job.scheduledPublishAt!).toLocaleString()}`
              : 'Schedule publish'}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              isScheduled ? 'bg-zinc-900 hover:bg-zinc-800' : 'bg-zinc-100 hover:bg-zinc-200'
            }`}
          >
            <Clock size={11} className={isScheduled ? 'text-white' : 'text-zinc-500'} strokeWidth={2.5} />
          </button>
        )}
        {/* Fork to Carousel — reel cards only */}
        {job.format === 'reel' && (
          <button
            onClick={handleForkCarousel}
            disabled={forking}
            title="Create a static Carousel from this Reel"
            className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center transition-colors disabled:opacity-50"
          >
            {forking
              ? <Loader2 size={11} className="animate-spin text-zinc-500" />
              : <Images size={11} className="text-zinc-500" strokeWidth={2.5} />}
          </button>
        )}
        {/* Delete */}
        <button
          onClick={handleDelete}
          disabled={deleting}
          title="Delete this job"
          className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-red-100 flex items-center justify-center transition-colors disabled:opacity-50 group"
        >
          {deleting
            ? <Loader2 size={11} className="animate-spin text-zinc-500" />
            : <Trash2 size={11} className="text-zinc-500 group-hover:text-red-500" strokeWidth={2.5} />}
        </button>
      </div>
      {msg && (
        <p className={`mt-1.5 text-[9px] font-semibold px-1.5 py-0.5 rounded border leading-tight text-right whitespace-nowrap ${msgCls}`}>
          {msg.text}
        </p>
      )}
      {showScheduleModal && (
        <SchedulePublishModal
          job={job}
          onClose={() => setShowScheduleModal(false)}
          onSaved={async () => { setShowScheduleModal(false); await onRefetch() }}
        />
      )}
    </div>
  )
}
