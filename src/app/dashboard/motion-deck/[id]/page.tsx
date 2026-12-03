'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { api } from '@/lib/api-client'
import type { Job } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import { ChevronLeft, Pencil, Loader2 } from 'lucide-react'
import { DeckActions } from '@/components/DeckActions'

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

export default function MotionDeckViewPage() {
  const params = useParams()
  const router = useRouter()
  const jobId = params.id as string

  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [publishBusy, setPublishBusy] = useState(false)
  const [publishLinkedInBusy, setPublishLinkedInBusy] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)

  useEffect(() => {
    api.getJob(jobId)
      .then(d => setJob(d.job))
      .catch(() => setError('Job not found'))
  }, [jobId])

  async function handlePublish() {
    setPublishBusy(true)
    setPublishError(null)
    try {
      await api.rerunStage(jobId, 10)
      const done = await pollJobUntilDone(jobId)
      setJob(done)
      if (done.publishResult && isPublishResultBlocked(done.publishResult)) {
        setPublishError('Upgrade to publish — this deck could be live on Instagram in one click.')
      } else if (done.publishResult?.simulated) {
        setPublishError('Simulated — META credentials not configured')
      } else if (!done.publishResult) {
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
      setJob(prev => prev ? { ...prev, linkedInResult, linkedInError: null } : prev)
    } catch {
      const { job: refetched } = await api.getJob(jobId)
      setJob(refetched)
    } finally {
      setPublishLinkedInBusy(false)
    }
  }

  if (error && !job) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-[13px] text-red-500">{error}</p>
        <button onClick={() => router.back()} className="text-[12px] text-zinc-400 hover:text-black">← Back</button>
      </div>
    )
  }
  if (!job) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  const scenes = job.motionScenes ?? []
  const videoUrl = job.finalVideoPath ? api.videoUrl(job.id) : null

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── Breadcrumb header ── */}
      <div className="shrink-0 h-11 border-b border-black/[0.06] bg-[#F5F5F7]/80 backdrop-blur flex items-center gap-2 px-6">
        <button
          onClick={() => router.push('/dashboard/motion-deck')}
          className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-black transition-colors font-medium"
        >
          <ChevronLeft size={12} strokeWidth={2.5} />
          All motion decks
        </button>
        <span className="text-zinc-300 text-[11px]">/</span>
        <span className="flex-1 text-[11px] font-semibold text-black uppercase tracking-wide truncate">
          {job.topic ?? 'Untitled'}
        </span>
        <button
          onClick={() => router.push(`/dashboard/motion-deck/${jobId}/edit`)}
          className="flex items-center gap-1.5 text-[11px] font-semibold border border-black/10 bg-white rounded-lg px-3 py-1.5 hover:border-black/25 transition-colors text-black shrink-0"
        >
          <Pencil size={10} strokeWidth={2.5} />
          Edit
        </button>
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto p-6 space-y-8">

          {job.error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12px] text-red-700 leading-snug">
              <span className="font-bold block mb-0.5">Render failed</span>
              {job.error}
            </div>
          )}

          {/* ── Video preview — the exact file that gets uploaded to Instagram/LinkedIn ── */}
          <section className="flex flex-col items-center">
            {videoUrl ? (
              <video
                key={job.finalVideoPath}
                src={videoUrl}
                controls
                playsInline
                className="w-full max-w-[360px] rounded-2xl bg-black shadow-[0_8px_40px_rgba(0,0,0,0.15)] aspect-[9/16] object-contain"
              />
            ) : job.status === 'running' ? (
              <div className="w-full max-w-[360px] aspect-[9/16] rounded-2xl bg-zinc-100 flex flex-col items-center justify-center gap-2">
                <Loader2 size={18} className="animate-spin text-zinc-400" />
                <p className="text-[12px] text-zinc-400">Rendering video…</p>
              </div>
            ) : (
              <div className="w-full max-w-[360px] aspect-[9/16] rounded-2xl bg-zinc-100 flex items-center justify-center">
                <p className="text-[12px] text-zinc-400 text-center px-6">Video appears after generation.</p>
              </div>
            )}
          </section>

          {/* ── Scenes (read-only) ── */}
          {scenes.length > 0 && (
            <section>
              <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-4">Scenes</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {scenes.map(scene => {
                  const primaryText = scene.content.headline ?? scene.content.body ?? scene.content.longformText ?? Object.values(scene.content)[0] ?? ''
                  return (
                    <div key={scene.sceneId} className="rounded-2xl border border-zinc-200 p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
                          scene.type === 'cta' ? 'bg-zinc-800 text-white' :
                          scene.type === 'scroll' ? 'bg-zinc-100 text-zinc-600' :
                          'bg-black text-white'
                        }`}>{scene.type}</span>
                        <span className="text-[9px] text-zinc-300 ml-auto">#{scene.sceneId}</span>
                      </div>
                      <p className="text-[13px] font-bold text-black leading-snug">{primaryText}</p>
                      {scene.narration && (
                        <p className="text-[11px] text-zinc-400 leading-relaxed">{scene.narration}</p>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* ── Publish section ── */}
          <section>
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-4">Publish</p>
            <div className="max-w-sm">
              <DeckActions
                job={job}
                onPublish={handlePublish}
                publishBusy={publishBusy}
                publishError={publishError}
                onPublishLinkedIn={handlePublishLinkedIn}
                publishLinkedInBusy={publishLinkedInBusy}
              />
            </div>
          </section>

        </div>
      </div>

    </div>
  )
}
