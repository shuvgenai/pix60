'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { api } from '@/lib/api-client'
import type { Job, MotionScene } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import { ChevronLeft, Loader2, Save } from 'lucide-react'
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

const CONTENT_LABELS: Record<string, string> = {
  headline: 'Headline',
  body: 'Body',
  longformText: 'Long-form text',
  commentTriggerKeyword: 'Comment trigger keyword',
  offerLine: 'Offer line',
}

// ── Per-scene edit card ────────────────────────────────────────────────────────
function SceneEditCard({
  scene,
  jobId,
  onSaved,
}: {
  scene: MotionScene
  jobId: string
  onSaved: (updated: MotionScene) => void
}) {
  const [narration, setNarration] = useState(scene.narration)
  const [content, setContent] = useState<Record<string, string>>(scene.content)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setNarration(scene.narration) }, [scene.narration])
  useEffect(() => { setContent(scene.content) }, [scene.content])

  const dirty = narration !== scene.narration ||
    Object.keys(content).some(k => content[k] !== scene.content[k])

  async function handleSave() {
    if (!dirty) return
    setSaving(true)
    setError(null)
    try {
      await api.editScene(jobId, scene.sceneId, { narration, content })
      onSaved({ ...scene, narration, content })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-zinc-200 overflow-hidden">
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
            scene.type === 'cta' ? 'bg-zinc-800 text-white' :
            scene.type === 'scroll' ? 'bg-zinc-100 text-zinc-600' :
            'bg-black text-white'
          }`}>{scene.type}</span>
          <span className="text-[9px] text-zinc-300 ml-auto">#{scene.sceneId}</span>
        </div>

        <div className="space-y-2">
          {Object.keys(scene.content).map(key => (
            <div key={key}>
              <label className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 block mb-1">
                {CONTENT_LABELS[key] ?? key}
              </label>
              {key === 'longformText' || key === 'body' ? (
                <textarea
                  value={content[key] ?? ''}
                  onChange={e => setContent(prev => ({ ...prev, [key]: e.target.value }))}
                  rows={3}
                  className="w-full text-[12px] text-zinc-600 bg-white border border-zinc-200 focus:border-zinc-500 rounded-lg px-3 py-2 outline-none resize-none transition-colors"
                />
              ) : (
                <input
                  value={content[key] ?? ''}
                  onChange={e => setContent(prev => ({ ...prev, [key]: e.target.value }))}
                  className="w-full text-[13px] font-bold bg-white border border-zinc-200 focus:border-zinc-500 rounded-lg px-3 py-2 outline-none transition-colors"
                />
              )}
            </div>
          ))}

          <div>
            <label className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 block mb-1">Narration</label>
            <textarea
              value={narration}
              onChange={e => setNarration(e.target.value)}
              placeholder="Voiceover narration for this scene"
              rows={3}
              className="w-full text-[12px] text-zinc-600 bg-white border border-zinc-200 focus:border-zinc-500 rounded-lg px-3 py-2 outline-none resize-none transition-colors"
            />
          </div>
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
            {saved ? 'Saved ✓' : 'Save scene'}
          </button>
          <span className="text-[10px] text-zinc-400">~{scene.targetDurationSec}s target</span>
        </div>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function MotionDeckEditPage() {
  const params = useParams()
  const router = useRouter()
  const jobId = params.id as string

  const [job, setJob] = useState<Job | null>(null)
  const [scenes, setScenes] = useState<MotionScene[]>([])
  const [error, setError] = useState<string | null>(null)
  const [publishBusy, setPublishBusy] = useState(false)
  const [publishLinkedInBusy, setPublishLinkedInBusy] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)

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

  useEffect(() => {
    api.getJob(jobId)
      .then(d => {
        setJob(d.job)
        setScenes(d.job.motionScenes ?? [])
      })
      .catch(() => setError('Job not found'))
  }, [jobId])

  if (error && !job) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-[13px] text-red-500">{error}</p>
        <button onClick={() => router.back()} className="text-[12px] text-zinc-400 hover:text-black">← Back</button>
      </div>
    )
  }
  if (!job || scenes.length === 0) {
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
          onClick={() => router.push('/dashboard/motion-deck')}
          className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-black transition-colors font-medium"
        >
          <ChevronLeft size={12} strokeWidth={2.5} />
          All motion decks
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

          {/* ── Scenes section ── */}
          <section>
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400 mb-4">Scenes</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {scenes.map(scene => (
                <SceneEditCard
                  key={scene.sceneId}
                  scene={scene}
                  jobId={jobId}
                  onSaved={updated =>
                    setScenes(prev => prev.map(s => s.sceneId === updated.sceneId ? updated : s))
                  }
                />
              ))}
            </div>
          </section>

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
