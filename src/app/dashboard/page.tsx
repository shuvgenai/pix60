'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import {
  CheckCircle2, AlertTriangle, Loader2, RefreshCw, RotateCcw,
  ChevronDown, ChevronUp, Check, X, Play, Zap, ExternalLink,
  Download, Eye, Pencil, Trash2, Film, Clock,
} from 'lucide-react'
import { useJobBoard } from '@/hooks/usePipeline'
import { api } from '@/lib/api-client'
import type { Job, DeckOverrides, ReelSlot, ReelTemplate } from '@/lib/schemas'
import { isPublishResultBlocked } from '@/lib/schemas'
import { renderMarkup } from '@/lib/utils/markup-render'
import { stripMarkup } from '@/lib/utils/markup'
import { DeckActions } from '@/components/DeckActions'
import { SafetyPanel } from '@/components/SafetyPanel'
import { ReelTemplatePicker } from '@/components/ReelTemplatePicker'
import { SlotEditor } from '@/components/SlotEditor'
import { ReelStartModal } from '@/components/ReelStartModal'
import { SchedulePublishModal } from '@/components/SchedulePublishModal'
import { MOTION_TEMPLATES } from '@/lib/motion-templates'

// ── Deck patterns ─────────────────────────────────────────────────────────────

const DECK_PATTERNS = [
  { id: 'listicle',      label: 'Listicle',     description: 'Numbered text-led points' },
  { id: 'stat-led',      label: 'Stat-Led',     description: 'Big number anchors each slide' },
  { id: 'number-led',    label: 'Number-Led',   description: 'Ordinal drives the flow' },
  { id: 'vs-comparison', label: 'VS Comparison',description: 'Two-column contrast per slide' },
  { id: 'showcase',      label: 'Showcase',     description: 'Image-first with annotation' },
  { id: 'mixed',         label: 'AI Picks',     description: 'Claude chooses per slide' },
] as const

// ── Column + Stage definitions ────────────────────────────────────────────────

const COLUMNS = [
  { id: 1 as const, label: 'Topic'      },
  { id: 2 as const, label: 'Content'    },
  { id: 3 as const, label: 'Carousel'   },
  { id: 4 as const, label: 'QA/Approve' },
  { id: 5 as const, label: 'Published'  },
]

const REEL_COLUMNS = COLUMNS.map(c =>
  c.id === 2 ? { ...c, label: 'Script' } :
  c.id === 3 ? { ...c, label: 'Render' } : c
)

const MOTION_DECK_COLUMNS = COLUMNS.map(c =>
  c.id === 3 ? { ...c, label: 'Motion Deck' } : c
)

// grid-mono is kept 'approved' in code (fallback default for jobs with no
// motionTemplateId) but excluded here by id — rejected look, must never
// appear as a user-facing picker option.
const MOTION_TEMPLATE_LIST = Object.values(MOTION_TEMPLATES)
  .filter(t => t.status === 'approved' && t.id !== 'grid-mono')
  .map(t => ({ id: t.id, name: t.name }))

const STAGES = [
  { id: 1, label: "Today's Topic",   shortLabel: 'Topic',    agents: [1,2,3], gate: 1,    rerunFrom: 2  },
  { id: 2, label: 'Create Content',  shortLabel: 'Content',  agents: [5],     gate: 2,    rerunFrom: 5  },
  { id: 3, label: 'Create Carousel', shortLabel: 'Carousel', agents: [4,6,7], gate: 3,    rerunFrom: 7  },
  { id: 4, label: 'QA & Caption',    shortLabel: 'QA',       agents: [8,9],   gate: 4,    rerunFrom: 8  },
  { id: 5, label: 'Publish',         shortLabel: 'Publish',  agents: [10],    gate: null, rerunFrom: 10 },
] as const

type StageStatus = 'queued' | 'running' | 'awaiting' | 'done' | 'failed'

const FONT_OPTIONS = [
  { value: 'barlow-condensed', label: 'Barlow Cond.' },
  { value: 'barlow',           label: 'Barlow'        },
  { value: 'inter',            label: 'Inter'         },
  { value: 'space-grotesk',    label: 'Space Grotesk' },
  { value: 'dm-sans',          label: 'DM Sans'       },
  { value: 'playfair',         label: 'Playfair'      },
]

const DECK_ROLES = ['title', 'subheading', 'body', 'footer'] as const
type DeckRole = typeof DECK_ROLES[number]
const ROLE_LABELS: Record<DeckRole, string> = {
  title: 'Title', subheading: 'Subheading', body: 'Body', footer: 'Footer',
}

// ── Helper functions ──────────────────────────────────────────────────────────

function getStageStatus(job: Job, stage: typeof STAGES[number]): StageStatus {
  const recs = stage.agents.map(id => job.agents.find(a => a.id === id))
  if (stage.gate && job.currentGate === stage.gate) return 'awaiting'
  if (recs.some(a => a?.status === 'failed')) return 'failed'
  if (recs.some(a => a?.status === 'running')) return 'running'
  if (recs.every(a => a?.status === 'done')) return 'done'
  return 'queued'
}

function getActiveStageId(job: Job): number {
  for (const s of STAGES) {
    const st = getStageStatus(job, s)
    if (st === 'awaiting' || st === 'running') return s.id
  }
  for (let i = STAGES.length - 1; i >= 0; i--) {
    if (getStageStatus(job, STAGES[i]) === 'done') return STAGES[i].id
  }
  return 1
}

function getJobColumn(job: Job): 1|2|3|4|5 {
  const blocked = !!(job.publishResult && isPublishResultBlocked(job.publishResult))
  if (job.publishResult && !blocked) return 5

  const pub = job.agents.find(a => a.id === 10)
  if (!blocked && pub && (pub.status === 'done' || pub.status === 'running')) return 5

  if (job.currentGate === 4) return 4
  const qaAgents = job.agents.filter(a => [8, 9].includes(a.id))
  if (qaAgents.some(a => ['running', 'done', 'awaiting_approval'].includes(a.status))) return 4

  if (job.currentGate === 3) return 3
  const carAgents = job.agents.filter(a => [4, 6, 7].includes(a.id))
  if (carAgents.some(a => ['running', 'done'].includes(a.status))) return 3

  if (job.currentGate === 2) return 2
  const contentAgent = job.agents.find(a => a.id === 5)
  if (contentAgent && ['running', 'done'].includes(contentAgent.status)) return 2

  return 1
}

function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10)
}

// ── Shared UI components ──────────────────────────────────────────────────────

function StatusBadge({ status }: { status: StageStatus }) {
  const labels: Record<StageStatus, string> = {
    queued: 'Queued', running: 'Running', awaiting: 'Awaiting approval',
    done: 'Complete', failed: 'Failed',
  }
  return (
    <span className={`text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full shrink-0 ${
      status === 'awaiting' ? 'bg-black text-white' :
      status === 'done'     ? 'bg-zinc-900 text-white' :
      status === 'running'  ? 'bg-black text-white animate-pulse' :
      status === 'failed'   ? 'bg-red-500 text-white' :
      'bg-zinc-100 text-zinc-400'
    }`}>{labels[status]}</span>
  )
}

function PanelHeader({ title, status, sub }: { title: string; status: StageStatus; sub?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-5">
      <div>
        <h2 className="text-[17px] font-black tracking-tight text-black">{title}</h2>
        {sub && <p className="text-[12px] text-zinc-400 mt-0.5">{sub}</p>}
      </div>
      <StatusBadge status={status} />
    </div>
  )
}

function PromptBox({
  value, onChange, placeholder, onRerun, busy, disabled, label,
}: {
  value: string; onChange: (v: string) => void; placeholder: string
  onRerun: () => void; busy: boolean; disabled?: boolean; label: string
}) {
  const isDisabled = disabled ?? busy
  return (
    <div className="border border-dashed border-zinc-200 rounded-xl p-4 space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-300">Rewrite with a prompt</p>
      <textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        rows={2}
        className="w-full text-[12px] text-black bg-transparent border-0 focus:outline-none resize-none placeholder:text-zinc-300"
      />
      <div className="flex justify-end">
        <button
          onClick={onRerun}
          disabled={isDisabled}
          className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-500 hover:text-black border border-zinc-200 hover:border-zinc-400 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40"
        >
          {busy ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
          {label}
        </button>
      </div>
    </div>
  )
}

function ApproveRow({ label, onApprove, disabled, working = false }: { label: string; onApprove: () => void; disabled: boolean; working?: boolean }) {
  return (
    <div className="flex justify-end border-t border-zinc-100 pt-4 mt-2">
      <button
        onClick={onApprove}
        disabled={disabled}
        className="px-6 py-2.5 bg-black text-white text-[13px] font-bold rounded-full hover:bg-zinc-800 disabled:opacity-40 transition-colors"
      >
        {working ? 'Working…' : label}
      </button>
    </div>
  )
}

// ── Stage 1: Today's Topic ────────────────────────────────────────────────────

function Stage1Panel({
  job, prompt, setPrompt, busy, onApprove, onRerun, status,
  selectedTopicId, onSelectTopic,
  selectedFormat, onSelectFormat,
  selectedTemplate, onSelectTemplate,
  reelSlots, onChangeReelSlots,
  selectedMotionTemplateId, onSelectMotionTemplateId,
}: {
  job: Job
  prompt: string; setPrompt: (v: string) => void; busy: string | null
  onApprove: (id: number, extra?: { format: 'carousel' | 'reel' | 'motion_deck'; reelTemplate?: string; reelSlots?: ReelSlot[]; motionTemplateId?: string }) => void
  onRerun: () => void; status: StageStatus
  selectedTopicId: number | null; onSelectTopic: (id: number) => void
  selectedFormat: 'carousel' | 'reel' | 'motion_deck'; onSelectFormat: (f: 'carousel' | 'reel' | 'motion_deck') => void
  selectedTemplate: ReelTemplate | null; onSelectTemplate: (t: ReelTemplate, slots: ReelSlot[]) => void
  reelSlots: ReelSlot[]; onChangeReelSlots: (s: ReelSlot[]) => void
  selectedMotionTemplateId: string | null; onSelectMotionTemplateId: (id: string) => void
}) {
  const topics = job.topics ?? []
  const isAwaiting = status === 'awaiting'
  const hasTopicSelected = selectedTopicId !== null
  const videoCount = reelSlots.filter(s => s.mediaType === 'video').length
  const canApproveReel = hasTopicSelected && selectedTemplate !== null && videoCount > 0
  const canApproveMotionDeck = hasTopicSelected && selectedMotionTemplateId !== null

  return (
    <div className="rounded-2xl border border-zinc-200 p-6 space-y-5">
      <PanelHeader
        title="Today's Topic"
        status={status}
        sub={isAwaiting ? 'Select a topic to continue' : undefined}
      />
      {topics.length === 0 && (
        <p className="text-[13px] text-zinc-400">Topics appear after Research + Topics agents complete.</p>
      )}
      <div className="space-y-2">
        {topics.map(topic => (
          <button
            key={topic.id}
            onClick={() => onSelectTopic(topic.id)}
            className={`w-full text-left rounded-xl border p-4 transition-all ${
              selectedTopicId === topic.id ? 'border-black bg-zinc-50' : 'border-zinc-100 hover:border-zinc-300'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-black shrink-0 ${
                selectedTopicId === topic.id ? 'bg-black text-white' : 'bg-zinc-100 text-zinc-400'
              }`}>{topic.rank}</div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                  <h3 className="text-[13px] font-bold text-black">{topic.title}</h3>
                  <span className="text-[10px] font-mono font-black bg-zinc-900 text-white px-1.5 py-0.5 rounded-full">{topic.score}</span>
                  {topic.selected && (
                    <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500 border border-zinc-300 px-1.5 py-0.5 rounded-full">Selected</span>
                  )}
                </div>
                <p className="text-[12px] text-zinc-500 leading-relaxed">{topic.evidence}</p>
              </div>
              {selectedTopicId === topic.id && <Check size={13} className="text-black shrink-0 mt-1" />}
            </div>
          </button>
        ))}
      </div>

      {/* ── Format chooser (shown once a topic is selected) ─────────────────── */}
      {isAwaiting && hasTopicSelected && (
        <div className="space-y-3 border-t border-zinc-100 pt-4">
          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Format</p>
          <div className="grid grid-cols-3 gap-2">
            {(['carousel', 'reel', 'motion_deck'] as const).map(fmt => (
              <button
                key={fmt}
                onClick={() => onSelectFormat(fmt)}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 transition-all ${
                  selectedFormat === fmt ? 'border-black bg-black text-white' : 'border-zinc-200 hover:border-zinc-400 text-black'
                }`}
              >
                <span className="text-[13px] font-black">
                  {fmt === 'carousel' ? '📸 Carousel' : fmt === 'reel' ? '🎬 Reel Carousel' : '🎞️ Motion Deck'}
                </span>
                <span className={`text-[10px] leading-snug ${selectedFormat === fmt ? 'text-white/70' : 'text-zinc-400'}`}>
                  {fmt === 'carousel'
                    ? 'Image-only, existing pipeline'
                    : fmt === 'reel'
                    ? 'Mixed images + video clips'
                    : 'Narrated scroll/static video'}
                </span>
              </button>
            ))}
          </div>

          {/* Reel template + slot editor */}
          {selectedFormat === 'reel' && (
            <div className="space-y-4 pt-2">
              <ReelTemplatePicker
                selected={selectedTemplate}
                onSelect={(t, slots) => onSelectTemplate(t, slots)}
                slideCount={6}
              />
              {selectedTemplate && (
                <SlotEditor
                  slots={reelSlots}
                  onChange={onChangeReelSlots}
                />
              )}
            </div>
          )}

          {/* Motion Deck template picker */}
          {selectedFormat === 'motion_deck' && (
            <div className="grid grid-cols-3 gap-2 pt-2">
              {MOTION_TEMPLATE_LIST.map(t => (
                <button
                  key={t.id}
                  onClick={() => onSelectMotionTemplateId(t.id)}
                  className={`rounded-xl border p-3 text-[12px] font-bold transition-all ${
                    selectedMotionTemplateId === t.id ? 'border-black bg-zinc-900 text-white' : 'border-zinc-200 hover:border-zinc-400 text-black'
                  }`}
                >
                  {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <PromptBox
        value={prompt}
        onChange={setPrompt}
        placeholder="e.g. Focus on cost savings and ROI for SMBs"
        onRerun={onRerun}
        busy={busy === 'rerun-1'}
        disabled={!!busy}
        label="Re-generate topics"
      />
      {isAwaiting && (
        <ApproveRow
          label={selectedFormat === 'reel' ? 'Generate Reel →' : selectedFormat === 'motion_deck' ? 'Generate Motion Deck →' : 'Approve Topic →'}
          onApprove={() => {
            if (selectedTopicId === null) return
            if (selectedFormat === 'reel') {
              onApprove(selectedTopicId, {
                format: 'reel',
                reelTemplate: selectedTemplate ?? undefined,
                reelSlots,
              })
            } else if (selectedFormat === 'motion_deck') {
              onApprove(selectedTopicId, {
                format: 'motion_deck',
                motionTemplateId: selectedMotionTemplateId ?? undefined,
              })
            } else {
              onApprove(selectedTopicId, { format: 'carousel' })
            }
          }}
          disabled={
            selectedTopicId === null ||
            !!busy ||
            (selectedFormat === 'reel' && !canApproveReel) ||
            (selectedFormat === 'motion_deck' && !canApproveMotionDeck)
          }
          working={busy === 'approve-1'}
        />
      )}
    </div>
  )
}

// ── Stage 2: Create Content ───────────────────────────────────────────────────

function Stage2Panel({
  job, prompt, setPrompt, busy, onApprove, onRerun, onSaveSlide, onSaveReelSlots, status,
}: {
  job: Job; prompt: string; setPrompt: (v: string) => void; busy: string | null
  onApprove: () => void; onRerun: () => void
  onSaveSlide: (id: number, data: { title: string; copy: string }) => Promise<void>
  onSaveReelSlots: (slots: ReelSlot[]) => Promise<void>
  status: StageStatus
}) {
  const script = job.scripts?.find(s => s.id === job.selectedScriptId) ?? job.scripts?.[0]
  const slides = script?.slides ?? []
  const isAwaiting = status === 'awaiting'
  const isReel = job.format === 'reel'
  const [editingSlide, setEditingSlide] = useState<number | null>(null)
  const [edits, setEdits] = useState<Record<number, { title: string; copy: string }>>({})
  const [saving, setSaving] = useState<number | null>(null)
  const [reelSlots, setReelSlots] = useState<ReelSlot[]>(job.reelSlots ?? [])
  const [savingSlots, setSavingSlots] = useState(false)

  async function handleSave(slideId: number) {
    const e = edits[slideId]
    if (!e) return
    setSaving(slideId)
    try { await onSaveSlide(slideId, e); setEditingSlide(null) }
    finally { setSaving(null) }
  }

  return (
    <div className="rounded-2xl border border-zinc-200 p-6 space-y-5">
      <PanelHeader
        title="Create Content"
        status={status}
        sub={isAwaiting ? 'Review slides — edit inline, then approve' : undefined}
      />
      {slides.length === 0 && (
        <p className="text-[13px] text-zinc-400">Content appears after the Content Agent runs.</p>
      )}
      <div className="space-y-1.5">
        {slides.map(slide => {
          const isEditing = editingSlide === slide.id
          const e = edits[slide.id]
          return (
            <div key={slide.id} className="rounded-xl border border-zinc-100 overflow-hidden">
              <div className="flex items-start gap-3 p-4">
                <span className={`text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full shrink-0 mt-0.5 ${
                  slide.type === 'hook' ? 'bg-black text-white' :
                  slide.type === 'cta'  ? 'bg-zinc-800 text-white' :
                  'bg-zinc-100 text-zinc-600'
                }`}>{slide.type}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-bold text-black leading-snug">{renderMarkup(slide.title)}</p>
                  <p className="text-[12px] text-zinc-500 mt-0.5 leading-relaxed">{renderMarkup(slide.copy)}</p>
                </div>
                <button
                  onClick={() => {
                    if (isEditing) { setEditingSlide(null) }
                    else { setEditingSlide(slide.id); setEdits(prev => ({ ...prev, [slide.id]: { title: slide.title, copy: slide.copy } })) }
                  }}
                  className="text-zinc-300 hover:text-black transition-colors shrink-0 pt-0.5"
                >
                  {isEditing ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              </div>
              {isEditing && (
                <div className="border-t border-zinc-100 p-4 bg-zinc-50 space-y-2">
                  <input
                    value={e?.title ?? slide.title}
                    onChange={ev => setEdits(prev => ({ ...prev, [slide.id]: { ...(prev[slide.id] ?? { title: slide.title, copy: slide.copy }), title: ev.target.value } }))}
                    className="w-full text-[13px] font-bold text-black bg-white border border-zinc-200 rounded-lg px-3 py-2 focus:outline-none focus:border-black"
                  />
                  <textarea
                    value={e?.copy ?? slide.copy}
                    onChange={ev => setEdits(prev => ({ ...prev, [slide.id]: { ...(prev[slide.id] ?? { title: slide.title, copy: slide.copy }), copy: ev.target.value } }))}
                    rows={3}
                    className="w-full text-[12px] text-zinc-600 bg-white border border-zinc-200 rounded-lg px-3 py-2 focus:outline-none focus:border-black resize-none"
                  />
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setEditingSlide(null)} className="text-[11px] text-zinc-400 hover:text-black border border-zinc-200 px-3 py-1.5 rounded-lg">Cancel</button>
                    <button onClick={() => handleSave(slide.id)} disabled={saving === slide.id}
                      className="text-[11px] font-bold text-white bg-black px-4 py-1.5 rounded-lg disabled:opacity-40">
                      {saving === slide.id ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {/* ── Reel slot overrides (shown for reel jobs at Gate 2) ─────────────── */}
      {isReel && reelSlots.length > 0 && (
        <div className="border-t border-zinc-100 pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Reel slot overrides</p>
            <button
              onClick={async () => {
                setSavingSlots(true)
                try { await onSaveReelSlots(reelSlots) } finally { setSavingSlots(false) }
              }}
              disabled={savingSlots}
              className="text-[11px] font-bold text-zinc-500 hover:text-black border border-zinc-200 hover:border-zinc-400 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40"
            >
              {savingSlots ? 'Saving…' : 'Save slots'}
            </button>
          </div>
          <SlotEditor
            slots={reelSlots}
            onChange={setReelSlots}
            slideTitles={Object.fromEntries(slides.map(s => [s.id, s.title]))}
          />
        </div>
      )}

      <PromptBox
        value={prompt}
        onChange={setPrompt}
        placeholder="e.g. Make the hook punchier, focus on time savings, shorten all copy"
        onRerun={onRerun}
        busy={busy === 'rerun-2'}
        disabled={!!busy}
        label="Rewrite all content"
      />
      {isAwaiting && (
        <ApproveRow label="Approve Content →" onApprove={onApprove} disabled={!!busy} />
      )}
    </div>
  )
}

// ── Stage 3: Create Carousel ──────────────────────────────────────────────────

function Stage3Panel({
  job, deckOverrides, setDeckOverrides, busy, onApprove, onRerender, status,
}: {
  job: Job; deckOverrides: DeckOverrides; setDeckOverrides: (ov: DeckOverrides) => void
  busy: string | null; onApprove: () => void; onRerender: (deckPattern: string | null, themeId: string | null) => void; status: StageStatus
}) {
  const slides = job.slides ?? []
  const isAwaiting = status === 'awaiting'
  const jobRunning = job.status === 'running'
  const [deckPattern, setDeckPattern] = React.useState<string | null>(job.deckPattern ?? null)
  const [themeId, setThemeId] = React.useState<string | null>(job.themeId ?? null)
  const [renderKey, setRenderKey] = React.useState(0)
  const slideAgent = job.agents.find(a => a.id === 7)
  const slideAgentDoneAt = slideAgent?.completedAt ?? null
  const prevDoneAt = React.useRef<string | null>(slideAgentDoneAt)
  React.useEffect(() => {
    if (slideAgentDoneAt && slideAgentDoneAt !== prevDoneAt.current) {
      setRenderKey(k => k + 1)
    }
    prevDoneAt.current = slideAgentDoneAt
  }, [slideAgentDoneAt])

  function setOverride(role: DeckRole, key: string, value: string | number | null) {
    setDeckOverrides({ ...deckOverrides, [role]: { ...(deckOverrides[role] ?? {}), [key]: value } })
  }

  const colorOpts = [
    { id: 'auto', label: 'Auto' },
    { id: 'black', label: '■' },
    { id: 'white', label: '□' },
  ]

  // Reel-only agent status badges
  const reelAgents = job.agents.filter(a => a.id === 11 || a.id === 12)
  const isReel = job.format === 'reel'

  return (
    <div className="rounded-2xl border border-zinc-200 p-6 space-y-6">
      <PanelHeader
        title={isReel ? 'Create Reel Carousel' : 'Create Carousel'}
        status={status}
        sub={isAwaiting ? 'Review slides, adjust styles, then approve' : undefined}
      />

      {/* Reel sub-agent status */}
      {isReel && reelAgents.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {reelAgents.map(a => (
            <div key={a.id} className={`flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full border ${
              a.status === 'done'    ? 'border-zinc-200 text-zinc-500 bg-zinc-50' :
              a.status === 'running' ? 'border-black text-black animate-pulse' :
              a.status === 'failed'  ? 'border-red-300 text-red-500 bg-red-50' :
              'border-zinc-100 text-zinc-300'
            }`}>
              {a.id === 11 ? '🎬' : '🎥'} {a.name}
              {a.status === 'running' && <Loader2 size={9} className="animate-spin" />}
              {a.status === 'done' && <Check size={9} />}
            </div>
          ))}
        </div>
      )}

      {slides.length > 0 ? (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {slides.map((slide, i) => {
            const url = slide.imagePath ? `${api.fileUrl(job.id, slide.imagePath)}?v=${renderKey}` : null
            return (
              <div key={slide.id} className="relative rounded-lg overflow-hidden bg-zinc-100" style={{ paddingBottom: '125%' }}>
                {url
                  ? <img src={url} alt="" className="absolute inset-0 w-full h-full object-cover" />
                  : <div className="absolute inset-0 flex items-center justify-center text-[10px] text-zinc-400">{i + 1}</div>
                }
                <span className="absolute bottom-1 left-1 text-[8px] font-bold text-white bg-black/40 px-1 rounded">{slide.type}</span>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-xl bg-zinc-50 border border-zinc-100 p-8 text-center">
          {status === 'running'
            ? <div className="flex items-center justify-center gap-2 text-[12px] text-zinc-400"><Loader2 size={14} className="animate-spin" /> Generating slides…</div>
            : <p className="text-[12px] text-zinc-400">Slides appear after generation.</p>
          }
        </div>
      )}
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400 mb-3">
          Layout Template
        </p>
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {DECK_PATTERNS.map(p => {
            const isSelected = deckPattern === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => { const next = isSelected ? null : p.id; setDeckPattern(next); onRerender(next, themeId); }}
                disabled={!!busy || jobRunning}
                className={`flex-shrink-0 flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border text-left transition-all disabled:opacity-40
                  ${isSelected
                    ? 'border-black bg-black text-white'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'}`}
              >
                <span className="text-[12px] font-bold whitespace-nowrap">{p.label}</span>
                <span className={`text-[10px] leading-snug whitespace-nowrap ${isSelected ? 'text-white/70' : 'text-zinc-400'}`}>
                  {p.description}
                </span>
              </button>
            )
          })}
        </div>
        {deckPattern && (
          <p className="text-[10px] text-zinc-400 mt-2">
            Selected: <span className="font-semibold text-zinc-600">{DECK_PATTERNS.find(p => p.id === deckPattern)?.label}</span>
            {' '}
            <button type="button" onClick={() => setDeckPattern(null)} className="text-zinc-300 hover:text-zinc-500 transition-colors">✕ clear</button>
          </p>
        )}
      </div>

      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400 mb-3">
          Design Theme
        </p>
        <div className="flex gap-2 pb-1">
          {[
            { id: null,       label: 'Default',  description: 'Barlow · ghost num · dot' },
            { id: 'editorial', label: 'Editorial', description: 'Playfair · hairline · no ghost' },
          ].map(t => {
            const isSelected = themeId === t.id
            return (
              <button
                key={t.id ?? '__default'}
                type="button"
                onClick={() => { setThemeId(t.id); onRerender(deckPattern, t.id); }}
                disabled={!!busy || jobRunning}
                className={`flex-shrink-0 flex flex-col gap-0.5 px-3 py-2.5 rounded-xl border text-left transition-all disabled:opacity-40
                  ${isSelected
                    ? 'border-black bg-black text-white'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'}`}
              >
                <span className="text-[12px] font-bold whitespace-nowrap">{t.label}</span>
                <span className={`text-[10px] leading-snug whitespace-nowrap ${isSelected ? 'text-white/70' : 'text-zinc-400'}`}>
                  {t.description}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400 mb-3">
          Style Overrides <span className="font-normal text-zinc-300">— this deck only</span>
        </p>
        <div className="space-y-1.5">
          <div className="grid grid-cols-[80px_1fr_56px_auto] gap-2 px-2 mb-1">
            {['Role', 'Font', 'Size', 'Color'].map(h => (
              <span key={h} className="text-[9px] font-bold uppercase tracking-widest text-zinc-300">{h}</span>
            ))}
          </div>
          {DECK_ROLES.map(role => {
            const ov = deckOverrides[role] ?? {}
            return (
              <div key={role} className="grid grid-cols-[80px_1fr_56px_auto] gap-2 items-center px-2 py-1.5 rounded-lg hover:bg-zinc-50 transition-colors">
                <span className="text-[11px] font-semibold text-black">{ROLE_LABELS[role]}</span>
                <select
                  value={ov.font ?? ''}
                  onChange={e => setOverride(role, 'font', e.target.value || null)}
                  className="text-[10px] text-black bg-white border border-zinc-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-black"
                >
                  <option value="">Inherit</option>
                  {FONT_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
                <input
                  type="number"
                  value={ov.size ?? ''}
                  min={8} max={200}
                  onChange={e => setOverride(role, 'size', e.target.value ? Number(e.target.value) : null)}
                  placeholder="—"
                  className="text-[11px] text-black bg-white border border-zinc-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-black text-center w-full"
                />
                <div className="flex gap-1">
                  {colorOpts.map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => setOverride(role, 'colorId', ov.colorId === opt.id ? null : opt.id)}
                      title={opt.id}
                      className={`text-[10px] font-semibold w-8 h-7 rounded-md transition-all ${
                        ov.colorId === opt.id ? 'bg-black text-white' : 'text-zinc-400 border border-zinc-200 hover:border-zinc-400'
                      }`}
                    >{opt.label}</button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={() => onRerender(deckPattern, themeId)}
            disabled={!!busy || jobRunning}
            className="flex items-center gap-1.5 text-[12px] font-bold text-black border border-zinc-200 hover:border-black px-4 py-2 rounded-full transition-colors disabled:opacity-40"
          >
            <RotateCcw size={12} />
            {busy === 'rerun-3' ? 'Rendering…' : 'Save Styles & Re-render'}
          </button>
          <span className="text-[11px] text-zinc-400">Saves overrides, re-renders slides</span>
        </div>
      </div>
      {isAwaiting && (
        <ApproveRow label="Approve Carousel →" onApprove={onApprove} disabled={!!busy} />
      )}
    </div>
  )
}

// ── Stage 4: QA & Caption ─────────────────────────────────────────────────────

function Stage4Panel({
  job, captionEdit, setCaptionEdit, hashtagsEdit, setHashtagsEdit,
  prompt, setPrompt, busy, onApprove, onRerun, onSaveCaption, status,
}: {
  job: Job; captionEdit: string; setCaptionEdit: (v: string) => void
  hashtagsEdit: string; setHashtagsEdit: (v: string) => void
  prompt: string; setPrompt: (v: string) => void; busy: string | null
  onApprove: () => void; onRerun: () => void
  onSaveCaption: () => Promise<void>; status: StageStatus
}) {
  const qa = job.qaResult
  const slides = job.slides ?? []
  const isAwaiting = status === 'awaiting'
  const [editingCaption, setEditingCaption] = useState(false)
  const [savingCaption, setSavingCaption] = useState(false)

  async function handleSaveCaption() {
    setSavingCaption(true)
    try { await onSaveCaption(); setEditingCaption(false) }
    finally { setSavingCaption(false) }
  }

  return (
    <div className="rounded-2xl border border-zinc-200 p-6 space-y-5">
      <PanelHeader
        title="QA & Caption"
        status={status}
        sub={isAwaiting ? 'Review QA result and caption, then approve to publish' : undefined}
      />
      {qa && (
        <div className={`rounded-xl border p-4 ${qa.passed ? 'border-zinc-200 bg-zinc-50' : 'border-red-200 bg-red-50'}`}>
          <div className="flex items-center gap-2 mb-2">
            {qa.passed
              ? <CheckCircle2 size={14} className="text-black" strokeWidth={2.5} />
              : <AlertTriangle size={14} className="text-red-500" strokeWidth={2.5} />
            }
            <span className="text-[13px] font-bold text-black">
              QA {qa.passed ? 'Passed' : `Failed — ${qa.issues.length} issue${qa.issues.length !== 1 ? 's' : ''}`}
            </span>
          </div>
          {qa.issues.map((issue, i) => (
            <p key={i} className="text-[12px] text-red-600 ml-5">✕ {issue}</p>
          ))}
          {qa.warnings.map((w, i) => (
            <p key={i} className="text-[12px] text-zinc-500 ml-5">⚠ {w}</p>
          ))}
        </div>
      )}
      {slides.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {slides.map((slide, i) => {
            const url = slide.imagePath ? api.fileUrl(job.id, slide.imagePath) : null
            return (
              <div key={slide.id} className="relative rounded-lg overflow-hidden bg-zinc-100" style={{ paddingBottom: '125%' }}>
                {url
                  ? <img src={url} alt="" className="absolute inset-0 w-full h-full object-cover" />
                  : <div className="absolute inset-0 flex items-center justify-center text-[10px] text-zinc-400">{i + 1}</div>
                }
              </div>
            )
          })}
        </div>
      )}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">Caption</p>
          <button onClick={() => setEditingCaption(!editingCaption)} className="text-[11px] text-zinc-400 hover:text-black transition-colors">
            {editingCaption ? 'Cancel' : 'Edit'}
          </button>
        </div>
        {editingCaption ? (
          <div className="space-y-2">
            <textarea value={captionEdit} onChange={e => setCaptionEdit(e.target.value)} rows={6}
              className="w-full text-[13px] text-black bg-white border border-zinc-200 rounded-xl px-4 py-3 resize-none focus:outline-none focus:border-black" />
            <textarea value={hashtagsEdit} onChange={e => setHashtagsEdit(e.target.value)} rows={2}
              placeholder="#tag1 #tag2 #tag3"
              className="w-full text-[12px] font-mono text-zinc-500 bg-white border border-zinc-200 rounded-xl px-4 py-3 resize-none focus:outline-none focus:border-black" />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setEditingCaption(false)} className="text-[11px] text-zinc-400 border border-zinc-200 px-3 py-1.5 rounded-lg">Cancel</button>
              <button onClick={handleSaveCaption} disabled={savingCaption}
                className="text-[11px] font-bold text-white bg-black px-4 py-1.5 rounded-lg disabled:opacity-40">
                {savingCaption ? 'Saving…' : 'Save Caption'}
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-zinc-50 rounded-xl p-4 space-y-2">
            <p className="text-[13px] text-black leading-relaxed whitespace-pre-wrap">{job.caption ? stripMarkup(job.caption) : '—'}</p>
            <p className="text-[11px] font-mono text-zinc-400 leading-relaxed">{(job.hashtags ?? []).join(' ')}</p>
          </div>
        )}
      </div>
      <PromptBox
        value={prompt}
        onChange={setPrompt}
        placeholder="e.g. Shorten caption to 100 words, stronger first line, fewer hashtags"
        onRerun={onRerun}
        busy={busy === 'rerun-4'}
        disabled={!!busy}
        label="Re-run Caption + QA"
      />
      {isAwaiting && <SafetyPanel job={job} />}
      {isAwaiting && (
        <ApproveRow label="Approve & Publish →" onApprove={onApprove} disabled={!!busy} />
      )}
    </div>
  )
}

// ── Stage 5: Publish ──────────────────────────────────────────────────────────

function Stage5Panel({
  job, busy, onPublish, onPublishLinkedIn, status,
}: {
  job: Job; busy: string | null; onPublish: () => Promise<void>; onPublishLinkedIn: () => Promise<void>; status: StageStatus
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 p-6 space-y-5">
      <PanelHeader title="Publish" status={status} />
      {status === 'queued' ? (
        <p className="text-[13px] text-zinc-400 text-center py-4">Waiting for Gate 4 approval.</p>
      ) : status === 'running' ? (
        <div className="flex items-center justify-center gap-2 py-4">
          <Loader2 size={14} className="animate-spin text-zinc-400" />
          <p className="text-[13px] text-zinc-400">Publishing…</p>
        </div>
      ) : (
        <DeckActions
          job={job}
          onPublish={onPublish}
          publishBusy={busy === 'rerun-5'}
          publishError={status === 'failed' ? (job.error ?? 'Unknown error') : undefined}
          onPublishLinkedIn={onPublishLinkedIn}
          publishLinkedInBusy={busy === 'publish-li'}
        />
      )}
    </div>
  )
}

// ── Past job: read-only drawer content ────────────────────────────────────────

function PastJobDetail({ job }: { job: Job }) {
  const slides = job.slides ?? []
  const col = getJobColumn(job)

  return (
    <div className="space-y-6">
      {/* Stage progress trail */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {COLUMNS.map((c, i) => (
          <span key={c.id} className="flex items-center gap-1.5">
            <span className={`text-[10px] font-bold uppercase tracking-widest ${
              c.id <= col ? 'text-black' : 'text-zinc-300'
            }`}>{c.label}</span>
            {i < COLUMNS.length - 1 && (
              <span className={`text-[10px] ${c.id < col ? 'text-zinc-400' : 'text-zinc-200'}`}>→</span>
            )}
          </span>
        ))}
      </div>

      {/* Slides */}
      {slides.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400 mb-2">
            Slides <span className="font-normal text-zinc-300">({slides.length})</span>
          </p>
          <div className="grid grid-cols-4 gap-2">
            {slides.map((slide, i) => {
              const url = slide.imagePath ? api.fileUrl(job.id, slide.imagePath) : null
              return (
                <div key={slide.id} className="relative rounded-lg overflow-hidden bg-zinc-100" style={{ paddingBottom: '125%' }}>
                  {url
                    ? <img src={url} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    : <div className="absolute inset-0 flex items-center justify-center text-[10px] text-zinc-400">{i + 1}</div>
                  }
                  <span className="absolute bottom-1 left-1 text-[7px] font-bold text-white bg-black/40 px-1 rounded">{slide.type}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Caption */}
      {job.caption && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400 mb-2">Caption</p>
          <div className="bg-zinc-50 rounded-xl p-4 space-y-2">
            <p className="text-[13px] text-black leading-relaxed whitespace-pre-wrap">{stripMarkup(job.caption)}</p>
            {(job.hashtags?.length ?? 0) > 0 && (
              <p className="text-[11px] font-mono text-zinc-400">{job.hashtags!.join(' ')}</p>
            )}
          </div>
        </div>
      )}

      {/* QA */}
      {job.qaResult && (
        <div className={`rounded-xl border p-4 ${job.qaResult.passed ? 'border-zinc-100 bg-zinc-50' : 'border-red-100 bg-red-50'}`}>
          <div className="flex items-center gap-2">
            {job.qaResult.passed
              ? <CheckCircle2 size={13} className="text-black" />
              : <AlertTriangle size={13} className="text-red-500" />}
            <span className="text-[12px] font-bold text-black">QA {job.qaResult.passed ? 'Passed' : 'Failed'}</span>
          </div>
          {job.qaResult.issues.map((issue, i) => (
            <p key={i} className="text-[11px] text-red-600 ml-5 mt-1">✕ {issue}</p>
          ))}
        </div>
      )}

      <SafetyPanel job={job} />

      {/* Publish result */}
      {job.publishResult && (
        isPublishResultBlocked(job.publishResult) ? (
          <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-4 space-y-1">
            <div className="flex items-center gap-2">
              <AlertTriangle size={13} className="text-zinc-500" />
              <span className="text-[12px] font-bold text-black">Publish blocked</span>
            </div>
            <p className="text-[11px] text-zinc-400">Upgrade to publish — this deck could be live on Instagram in one click.</p>
          </div>
        ) : (
          <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-4 space-y-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={13} className="text-black" />
              <span className="text-[12px] font-bold text-black">
                {job.publishResult.simulated ? 'Simulated publish' : 'Posted to Instagram'}
              </span>
            </div>
            {!job.publishResult.simulated && job.publishResult.postUrl && (
              <a href={job.publishResult.postUrl} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 text-[12px] font-semibold text-black underline hover:text-zinc-600">
                View on Instagram <ExternalLink size={11} />
              </a>
            )}
            <p className="text-[10px] text-zinc-400">{new Date(job.publishResult.publishedAt).toLocaleString()}</p>
          </div>
        )
      )}

      {slides.length === 0 && !job.caption && (
        <p className="text-[13px] text-zinc-400">No content generated for this job.</p>
      )}
    </div>
  )
}

// ── Active job: interactive drawer content ────────────────────────────────────

function ActiveJobDetail({ job, refetch }: { job: Job; refetch: () => Promise<void> }) {
  const [selectedStage, setSelectedStage] = useState<number | null>(null)
  const [prompts, setPrompts] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [archiving, setArchiving] = useState(false)

  const [selectedTopicId, setSelectedTopicId] = useState<number | null>(job.selectedTopicId ?? null)
  const [deckOverrides, setDeckOverrides] = useState<DeckOverrides>({})
  const [overridesLoaded, setOverridesLoaded] = useState(false)
  const [captionEdit, setCaptionEdit] = useState('')
  const [hashtagsEdit, setHashtagsEdit] = useState('')

  // Reel Carousel state
  const [selectedFormat, setSelectedFormat] = useState<'carousel' | 'reel' | 'motion_deck'>(
    job.format ?? 'carousel'
  )
  const [selectedTemplate, setSelectedTemplate] = useState<ReelTemplate | null>(
    (job.reelTemplate as ReelTemplate | null) ?? null
  )
  const [reelSlots, setReelSlots] = useState<ReelSlot[]>(job.reelSlots ?? [])

  // Motion Deck state
  const [selectedMotionTemplateId, setSelectedMotionTemplateId] = useState<string | null>(
    job.motionTemplateId ?? null
  )

  const prevGate = useRef<number | null | undefined>(undefined)

  useEffect(() => {
    if (job.currentGate !== prevGate.current || selectedStage === null) {
      prevGate.current = job.currentGate
      setSelectedStage(getActiveStageId(job))
    }
  }, [job.currentGate, job.status])

  useEffect(() => {
    setSelectedTopicId(job.selectedTopicId ?? null)
    if (job.caption) setCaptionEdit(job.caption)
    if (job.hashtags) setHashtagsEdit(job.hashtags.join(' '))
  }, [job.id])

  useEffect(() => {
    if (selectedStage === 3 && !overridesLoaded) {
      api.getDeckOverrides(job.id)
        .then(ov => { setDeckOverrides(ov); setOverridesLoaded(true) })
        .catch(() => setOverridesLoaded(true))
    }
  }, [selectedStage, job.id, overridesLoaded])

  useEffect(() => {
    setOverridesLoaded(false)
    setDeckOverrides({})
  }, [job.id])

  async function act(key: string, fn: () => Promise<unknown>) {
    setBusy(key)
    setError(null)
    try { await fn() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { await refetch(); setBusy(null) }
  }

  async function handleArchive() {
    if (!confirm('Archive this job and allow a fresh start?')) return
    setArchiving(true)
    setError(null)
    try { await api.archiveJob(); await refetch() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setArchiving(false) }
  }

  const stageStatuses = STAGES.map(s => ({ ...s, status: getStageStatus(job, s) }))

  return (
    <div className="space-y-5">
      {/* Archive + error row */}
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          {job.status === 'failed' && (
            <p className="text-[11px] text-red-500 font-medium truncate">{job.error?.slice(0, 60)}</p>
          )}
          {error && <p className="text-[12px] text-red-500 font-medium">{error}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {job.status === 'failed' && job.currentStage != null && (
            <button
              onClick={() => act('retry', () => api.rerunStage(job.id, job.currentStage!))}
              disabled={busy === 'retry'}
              className="text-[11px] font-semibold text-white bg-red-500 hover:bg-red-600 px-3 py-1.5 rounded-full transition-all disabled:opacity-40"
            >
              {busy === 'retry' ? 'Retrying…' : 'Retry'}
            </button>
          )}
          <button
            onClick={handleArchive}
            disabled={archiving || job.status === 'running'}
            className="text-[11px] font-semibold text-zinc-400 hover:text-red-500 border border-zinc-200 hover:border-red-300 px-3 py-1.5 rounded-full transition-all disabled:opacity-40"
          >
            {archiving ? 'Archiving…' : 'Start Over'}
          </button>
        </div>
      </div>

      {/* Stage strip */}
      <div className="grid grid-cols-5 gap-1.5">
        {stageStatuses.map(stage => {
          const isSel = selectedStage === stage.id
          const s = stage.status
          return (
            <button
              key={stage.id}
              onClick={() => setSelectedStage(stage.id)}
              className={`flex flex-col items-center text-center rounded-xl border p-2.5 gap-1 transition-all ${
                isSel          ? 'border-black bg-black text-white shadow-[0_2px_8px_rgba(0,0,0,0.15)]' :
                s==='awaiting' ? 'border-black text-black bg-white' :
                s==='running'  ? 'border-zinc-400 text-black bg-white' :
                s==='done'     ? 'border-zinc-200 text-zinc-500 bg-white' :
                s==='failed'   ? 'border-red-300 text-red-500 bg-red-50' :
                'border-zinc-100 text-zinc-300 bg-white'
              }`}
            >
              <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black ${
                isSel          ? 'bg-white text-black' :
                s==='done'     ? 'bg-black text-white' :
                s==='awaiting' ? 'bg-black text-white animate-pulse' :
                s==='running'  ? 'bg-black text-white animate-pulse' :
                s==='failed'   ? 'bg-red-500 text-white' :
                'bg-zinc-100 text-zinc-300'
              }`}>
                {s === 'done' && !isSel ? '✓' : stage.id}
              </div>
              <span className="text-[9px] font-bold leading-tight">{stage.shortLabel}</span>
            </button>
          )
        })}
      </div>

      {/* Stage panels */}
      {selectedStage === 1 && (
        <Stage1Panel
          job={job}
          prompt={prompts[1] ?? ''} setPrompt={v => setPrompts(p => ({ ...p, 1: v }))}
          busy={busy}
          onApprove={(id, extra) => act('approve-1', () => api.approveGate(1, {
            jobId: job.id,
            selectedTopicId: id,
            format: extra?.format ?? 'carousel',
            reelTemplate: extra?.reelTemplate,
            reelSlots: extra?.reelSlots,
            motionTemplateId: extra?.motionTemplateId,
          }))}
          onRerun={() => act('rerun-1', () => api.rerunStage(job.id, 2, prompts[1] || undefined))}
          status={stageStatuses[0].status}
          selectedTopicId={selectedTopicId}
          onSelectTopic={setSelectedTopicId}
          selectedFormat={selectedFormat}
          onSelectFormat={setSelectedFormat}
          selectedTemplate={selectedTemplate}
          onSelectTemplate={(t, slots) => { setSelectedTemplate(t); setReelSlots(slots) }}
          reelSlots={reelSlots}
          onChangeReelSlots={setReelSlots}
          selectedMotionTemplateId={selectedMotionTemplateId}
          onSelectMotionTemplateId={setSelectedMotionTemplateId}
        />
      )}
      {selectedStage === 2 && (
        <Stage2Panel
          job={job}
          prompt={prompts[2] ?? ''} setPrompt={v => setPrompts(p => ({ ...p, 2: v }))}
          busy={busy}
          onApprove={() => act('approve-2', () => api.approveGate(2, { jobId: job.id }))}
          onRerun={() => act('rerun-2', () => api.rerunStage(job.id, 5, prompts[2] || undefined))}
          onSaveSlide={async (id, data) => { await api.editSlide(job.id, id, data); await refetch() }}
          onSaveReelSlots={async (slots) => { await api.saveReelSlots(job.id, slots); await refetch() }}
          status={stageStatuses[1].status}
        />
      )}
      {selectedStage === 3 && (
        <Stage3Panel
          job={job} deckOverrides={deckOverrides} setDeckOverrides={setDeckOverrides}
          busy={busy}
          onApprove={() => act('approve-3', () => api.approveGate(3, { jobId: job.id }))}
          onRerender={(deckPattern, themeId) => act('rerun-3', async () => {
            await api.updateJob(job.id, { deckPattern: deckPattern ?? null, themeId: themeId ?? null })
            await api.saveDeckOverrides(job.id, deckOverrides)
            await api.rerunStage(job.id, 7)
          })}
          status={stageStatuses[2].status}
        />
      )}
      {selectedStage === 4 && (
        <Stage4Panel
          job={job} captionEdit={captionEdit} setCaptionEdit={setCaptionEdit}
          hashtagsEdit={hashtagsEdit} setHashtagsEdit={setHashtagsEdit}
          prompt={prompts[4] ?? ''} setPrompt={v => setPrompts(p => ({ ...p, 4: v }))}
          busy={busy}
          onApprove={() => act('approve-4', () => api.approveGate(4, { jobId: job.id }))}
          onRerun={() => act('rerun-4', () => api.rerunStage(job.id, 8, prompts[4] || undefined))}
          onSaveCaption={async () => {
            await api.editCaption(job.id, {
              caption: captionEdit,
              hashtags: hashtagsEdit.split(/[\s,]+/).filter(h => h.startsWith('#')),
            })
            await refetch()
          }}
          status={stageStatuses[3].status}
        />
      )}
      {selectedStage === 5 && (
        <Stage5Panel
          job={job} busy={busy}
          onPublish={() => act('rerun-5', () => api.rerunStage(job.id, 10))}
          onPublishLinkedIn={() => act('publish-li', () => api.publishToLinkedIn(job.id))}
          status={stageStatuses[4].status}
        />
      )}
    </div>
  )
}

// ── Job card ──────────────────────────────────────────────────────────────────

type ActionMsg = { text: string; type: 'success' | 'error' | 'warn' }

async function pollJobUntilDone(jobId: string): Promise<Job> {
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 1500))
    try {
      const { job } = await api.getJob(jobId)
      if (job.status !== 'running') return job
    } catch { /* ignore transient */ }
  }
  throw new Error('Timed out waiting for publish — check server logs')
}

// ── Card quick actions (View / Edit / Delete — all cards) ────────────────────

function CardQuickActions({
  job,
  isSelected,
  onOpenDrawer,
  onDeleted,
  refetch,
}: {
  job: Job
  isSelected: boolean
  onOpenDrawer: () => void
  onDeleted: () => void
  refetch: () => Promise<void>
}) {
  const router = useRouter()
  const [deleting, setDeleting] = useState(false)
  const [reelModalOpen, setReelModalOpen] = useState(false)

  const hasSlides = (job.slides?.length ?? 0) > 0
  const postUrl = job.publishResult && !isPublishResultBlocked(job.publishResult) && !job.publishResult.simulated ? job.publishResult.postUrl : null

  function handleView(e: React.MouseEvent) {
    e.stopPropagation()
    if (postUrl) {
      window.open(postUrl, '_blank', 'noopener,noreferrer')
    } else if (hasSlides) {
      router.push(`/dashboard/carousel/${job.id}`)
    } else {
      onOpenDrawer()
    }
  }

  function handleEdit(e: React.MouseEvent) {
    e.stopPropagation()
    if (hasSlides) {
      router.push(`/dashboard/carousel/${job.id}`)
    } else {
      onOpenDrawer()
    }
  }

  function handleForkReel(e: React.MouseEvent) {
    e.stopPropagation()
    if (!job.topic) return
    setReelModalOpen(true)
  }

  async function handleDelete(e: React.MouseEvent) {
    e.stopPropagation()
    const isPublished = !!(job.publishResult && !isPublishResultBlocked(job.publishResult) && !job.publishResult.simulated)
    const msg = isPublished
      ? `Delete "${job.topic ?? job.id}" from the board?\n\nThis removes the local record only. The live Instagram post is NOT affected.`
      : `Delete "${job.topic ?? job.id}" from the board?\n\nThis cannot be undone.`
    if (!confirm(msg)) return
    setDeleting(true)
    try {
      await api.deleteJob(job.id)
      onDeleted()
    } catch {
      // silent — board will still reflect state on next poll
    } finally {
      setDeleting(false)
    }
  }

  const iconBase = isSelected
    ? 'bg-white/10 hover:bg-white/20 text-white/60 hover:text-white'
    : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-400 hover:text-black'

  return (
    <div className="flex flex-col items-end gap-0.5" onClick={e => e.stopPropagation()}>
      <div className="flex items-center gap-1">
      <button
        onClick={handleView}
        title={postUrl ? 'View on Instagram' : hasSlides ? 'View carousel' : 'View details'}
        className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${iconBase}`}
      >
        {postUrl ? <ExternalLink size={10} strokeWidth={2.5} /> : <Eye size={10} strokeWidth={2.5} />}
      </button>
      <button
        onClick={handleEdit}
        title={hasSlides ? 'Edit carousel' : 'Open details'}
        className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${iconBase}`}
      >
        <Pencil size={10} strokeWidth={2.5} />
      </button>
      <button
        onClick={handleForkReel}
        disabled={!job.topic}
        title={job.topic ? 'Fork as Reel Carousel' : 'No topic yet'}
        className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-30 ${iconBase}`}
      >
        <Film size={10} strokeWidth={2.5} />
      </button>
      <button
        onClick={handleDelete}
        disabled={deleting}
        title="Delete from board"
        className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 ${
          isSelected
            ? 'bg-white/10 hover:bg-red-500/80 text-white/60 hover:text-white'
            : 'bg-zinc-100 hover:bg-red-100 text-zinc-400 hover:text-red-600'
        }`}
      >
        {deleting ? <Loader2 size={10} className="animate-spin" /> : <Trash2 size={10} strokeWidth={2.5} />}
      </button>
      </div>

      {/* Reel start modal — position:fixed so parent layout is unaffected */}
      {reelModalOpen && job.topic && (
        <ReelStartModal
          topic={{
            title: job.topic,
            evidence: job.topics?.find(t => t.id === job.selectedTopicId)?.evidence ?? '',
            score: job.topics?.find(t => t.id === job.selectedTopicId)?.score ?? 80,
          }}
          onClose={() => setReelModalOpen(false)}
          onSuccess={async () => {
            setReelModalOpen(false)
            await refetch()
          }}
        />
      )}
    </div>
  )
}

// ── Card actions (Download / Publish — slide-ready cards only) ────────────────

function LinkedInIcon({ size = 10 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  )
}

function InstagramIcon({ size = 10 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
      <path d="M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 2.16c3.203 0 3.585.016 4.85.071 1.17.055 1.805.249 2.227.415.562.217.96.477 1.382.896.419.42.679.819.896 1.381.164.422.36 1.057.413 2.227.057 1.266.07 1.646.07 4.85s-.015 3.585-.074 4.85c-.061 1.17-.256 1.805-.421 2.227-.224.562-.479.96-.899 1.382-.419.419-.824.679-1.38.896-.42.164-1.065.36-2.235.413-1.274.057-1.649.07-4.859.07-3.211 0-3.586-.015-4.859-.074-1.171-.061-1.816-.256-2.236-.421-.569-.224-.96-.479-1.379-.899-.421-.419-.69-.824-.9-1.38-.165-.42-.359-1.065-.42-2.235-.045-1.26-.061-1.649-.061-4.844 0-3.196.016-3.586.061-4.861.061-1.17.255-1.814.42-2.234.21-.57.479-.96.9-1.381.419-.419.81-.689 1.379-.898.42-.166 1.051-.36 2.221-.421 1.275-.045 1.65-.06 4.859-.06l.045.03zm0 3.678c-3.405 0-6.162 2.76-6.162 6.162 0 3.405 2.76 6.162 6.162 6.162 3.405 0 6.162-2.76 6.162-6.162 0-3.405-2.76-6.162-6.162-6.162zM12 16c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z" />
    </svg>
  )
}

function JobCardActions({
  job,
  isSelected,
  refetch,
}: {
  job: Job
  isSelected: boolean
  refetch: () => Promise<void>
}) {
  const [downloading, setDownloading] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [publishingLinkedIn, setPublishingLinkedIn] = useState(false)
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
    e.stopPropagation()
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
    e.stopPropagation()
    if (isRealPublish && !confirm('This posts a new copy to Instagram; the original stays live. Continue?')) return
    setPublishing(true)
    setMsg(null)
    try {
      await api.rerunStage(job.id, 10)
      const done = await pollJobUntilDone(job.id)
      await refetch()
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

  async function handlePublishLinkedIn(e: React.MouseEvent) {
    e.stopPropagation()
    setPublishingLinkedIn(true)
    setMsg(null)
    try {
      await api.publishToLinkedIn(job.id)
      await refetch()
      setMsg({ text: 'Posted to LinkedIn ✓', type: 'success' })
    } catch (e) {
      await refetch()
      setMsg({ text: e instanceof Error ? e.message : 'LinkedIn publish failed', type: 'error' })
    } finally { setPublishingLinkedIn(false) }
  }

  const iconBase = isSelected
    ? 'bg-white/10 hover:bg-white/20 text-white/60 hover:text-white'
    : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-400 hover:text-black'

  const msgCls = msg?.type === 'success' ? 'text-green-600 bg-green-50 border-green-200' :
                 msg?.type === 'warn'    ? 'text-amber-600 bg-amber-50 border-amber-200' :
                                          'text-red-600 bg-red-50 border-red-200'

  return (
    <div onClick={e => e.stopPropagation()}>
      <div className="flex items-center gap-1 justify-end">
        <button
          onClick={handleDownload}
          disabled={downloading}
          title="Download slides + caption (.zip)"
          className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 ${iconBase}`}
        >
          {downloading
            ? <Loader2 size={10} className="animate-spin" />
            : <Download size={10} strokeWidth={2.5} />}
        </button>
        <button
          onClick={handlePublish}
          disabled={publishing}
          title={isRealPublish ? 'Repost to Instagram (new copy, original stays live)' : 'Publish to Instagram'}
          className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 ${iconBase}`}
        >
          {publishing
            ? <Loader2 size={10} className="animate-spin" />
            : isRealPublish
            ? <RefreshCw size={10} strokeWidth={2.5} />
            : <InstagramIcon size={10} />}
        </button>
        {/* Schedule Publish — QA/Approve stage only */}
        {canSchedulePublish && (
          <button
            onClick={e => { e.stopPropagation(); setShowScheduleModal(true) }}
            title={isScheduled
              ? `Scheduled for ${new Date(job.scheduledPublishAt!).toLocaleString()}`
              : 'Schedule publish'}
            className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
              isScheduled
                ? (isSelected ? 'bg-white/30 text-white' : 'bg-zinc-900 text-white hover:bg-zinc-800')
                : iconBase
            }`}
          >
            <Clock size={10} strokeWidth={2.5} />
          </button>
        )}
        {job.linkedInResult ? (
          <a
            href={job.linkedInResult.postUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
            title="View on LinkedIn"
            className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
              isSelected
                ? 'bg-white/20 text-white'
                : 'bg-[#0A66C2]/10 text-[#0A66C2] hover:bg-[#0A66C2]/20'
            }`}
          >
            <LinkedInIcon size={10} />
          </a>
        ) : (
          <button
            onClick={handlePublishLinkedIn}
            disabled={publishingLinkedIn}
            title="Post to LinkedIn"
            className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 ${iconBase}`}
          >
            {publishingLinkedIn
              ? <Loader2 size={10} className="animate-spin" />
              : <LinkedInIcon size={10} />}
          </button>
        )}
      </div>
      {msg && (
        <p className={`mt-1.5 text-[9px] font-semibold px-1.5 py-0.5 rounded border leading-tight text-right ${msgCls}`}>
          {msg.text}
        </p>
      )}
      {showScheduleModal && (
        <SchedulePublishModal
          job={job}
          onClose={() => setShowScheduleModal(false)}
          onSaved={async () => { setShowScheduleModal(false); await refetch() }}
        />
      )}
    </div>
  )
}

function JobCard({
  job,
  isActive,
  isSelected,
  onClick,
  refetch,
  onDeleted,
}: {
  job: Job
  isActive: boolean
  isSelected: boolean
  onClick: () => void
  refetch: () => Promise<void>
  onDeleted: () => void
}) {
  const slideCount = job.slides?.length ?? 0
  const hasPublishableContent = job.format === 'motion_deck' ? !!job.finalVideoPath : slideCount > 0
  const isRunning = job.status === 'running'
  const isAwaiting = job.status === 'awaiting_approval'
  const isFailed = job.status === 'failed'
  const isPublished = !!(job.publishResult && !isPublishResultBlocked(job.publishResult) && !job.publishResult.simulated)

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onClick()}
      className={`w-full text-left rounded-2xl border p-4 space-y-3 transition-all cursor-pointer ${
        isSelected
          ? 'border-black bg-black shadow-lg'
          : isActive && isAwaiting
          ? 'border-black bg-white shadow-[0_2px_8px_rgba(0,0,0,0.10)]'
          : isActive && isRunning
          ? 'border-zinc-400 bg-white'
          : isFailed
          ? 'border-red-200 bg-red-50'
          : 'border-zinc-100 bg-white hover:border-zinc-300 hover:shadow-sm'
      }`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[9px] font-bold uppercase tracking-widest ${isSelected ? 'text-zinc-400' : 'text-zinc-300'}`}>
          {job.date}
        </span>
        <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full shrink-0 ${
          isSelected  ? 'bg-white/20 text-white' :
          isAwaiting  ? 'bg-black text-white animate-pulse' :
          isRunning   ? 'bg-zinc-900 text-white animate-pulse' :
          isFailed    ? 'bg-red-100 text-red-600' :
          isPublished ? 'bg-zinc-100 text-zinc-500' :
          'bg-zinc-100 text-zinc-400'
        }`}>
          {isAwaiting  ? `Gate ${job.currentGate}` :
           isRunning   ? 'Running' :
           isFailed    ? 'Failed' :
           isPublished ? '✓ Done' :
           'Done'}
        </span>
      </div>

      {/* Topic */}
      <p className={`text-[13px] font-bold leading-snug line-clamp-2 ${isSelected ? 'text-white' : 'text-black'}`}>
        {job.topic ?? (job.status === 'awaiting_approval' && job.currentGate === 1 ? 'Topics ready — select one' : 'Generating…')}
      </p>

      {/* Footer */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {isRunning && (
            <div className={`flex items-center gap-1 text-[10px] font-medium ${isSelected ? 'text-zinc-400' : 'text-zinc-400'}`}>
              <Loader2 size={9} className="animate-spin shrink-0" />
              Running
            </div>
          )}
          {isAwaiting && !isRunning && (
            <span className={`text-[10px] font-medium ${isSelected ? 'text-zinc-300' : 'text-zinc-500'}`}>
              Awaiting approval
            </span>
          )}
          {isFailed && (
            <span className="text-[10px] font-medium text-red-400 truncate">
              {job.error?.slice(0, 28) ?? 'Error'}
            </span>
          )}
          {!isActive && !isFailed && slideCount > 0 && (
            <span className={`text-[10px] font-medium ${isSelected ? 'text-zinc-400' : 'text-zinc-400'}`}>
              {slideCount} slides
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <CardQuickActions
            job={job}
            isSelected={isSelected}
            onOpenDrawer={onClick}
            onDeleted={onDeleted}
            refetch={refetch}
          />
          {hasPublishableContent && (
            <JobCardActions job={job} isSelected={isSelected} refetch={refetch} />
          )}
        </div>
      </div>
    </div>
  )
}

// ── Board column ──────────────────────────────────────────────────────────────

function BoardColumn({
  column,
  jobs,
  activeJobId,
  selectedJobId,
  onCardClick,
  onCardDelete,
  showRunCTA,
  onRunNow,
  runBusy,
  refetch,
}: {
  column: typeof COLUMNS[number]
  jobs: Job[]
  activeJobId: string | null
  selectedJobId: string | null
  onCardClick: (job: Job) => void
  onCardDelete: (jobId: string) => void
  showRunCTA: boolean
  onRunNow: () => void
  runBusy: boolean
  refetch: () => Promise<void>
}) {
  return (
    <div className="flex-none w-[240px] flex flex-col gap-2.5">
      {/* Column header */}
      <div className="flex items-center gap-2 px-1 mb-0.5">
        <span className="text-[10px] font-black uppercase tracking-[0.12em] text-zinc-400">
          {column.label}
        </span>
        {jobs.length > 0 && (
          <span className="text-[9px] font-bold text-zinc-300 bg-zinc-100 px-1.5 py-0.5 rounded-full">
            {jobs.length}
          </span>
        )}
      </div>

      {/* Cards */}
      {jobs.map(job => (
        <JobCard
          key={job.id}
          job={job}
          isActive={job.id === activeJobId}
          isSelected={selectedJobId === job.id}
          onClick={() => onCardClick(job)}
          refetch={refetch}
          onDeleted={() => onCardDelete(job.id)}
        />
      ))}

      {/* Run CTA ghost card (column 1 only, when no job today) */}
      {showRunCTA && (
        <button
          onClick={onRunNow}
          disabled={runBusy}
          className="w-full text-left rounded-2xl border border-dashed border-zinc-200 p-4 space-y-3 hover:border-zinc-400 transition-all group disabled:opacity-40"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-zinc-100 group-hover:bg-black flex items-center justify-center transition-colors shrink-0">
              <Zap size={11} className="text-zinc-400 group-hover:text-white transition-colors" />
            </div>
            <span className="text-[12px] font-bold text-zinc-400 group-hover:text-black transition-colors">
              {runBusy ? 'Starting…' : "Run today's deck"}
            </span>
          </div>
          <p className="text-[10px] text-zinc-300">{todayDateStr()}</p>
        </button>
      )}

      {/* Empty placeholder */}
      {jobs.length === 0 && !showRunCTA && (
        <div className="rounded-2xl border border-dashed border-zinc-100 p-5 text-center">
          <p className="text-[10px] text-zinc-200">—</p>
        </div>
      )}
    </div>
  )
}

// ── Card drawer ───────────────────────────────────────────────────────────────

function CardDrawer({
  job,
  isActive,
  refetch,
  onClose,
}: {
  job: Job
  isActive: boolean
  refetch: () => Promise<void>
  onClose: () => void
}) {
  return (
    <>
      <div className="fixed inset-0 right-[480px] bg-black/10 z-40" onClick={onClose} />
      <div className="fixed top-0 right-0 bottom-0 w-[480px] bg-white border-l border-zinc-100 shadow-2xl z-50 flex flex-col animate-slide-in-right">
        {/* Drawer header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-zinc-100 shrink-0">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400 mb-1">
              {job.date}{isActive ? ' · Active' : ''}
            </p>
            <h2 className="text-[16px] font-black tracking-tight text-black leading-tight line-clamp-2">
              {job.topic ?? (job.status === 'awaiting_approval' && job.currentGate === 1 ? 'Topics ready — select one' : 'Generating…')}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-300 hover:text-black transition-colors shrink-0 mt-0.5 p-1"
          >
            <X size={16} />
          </button>
        </div>

        {/* Drawer body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {isActive
            ? <ActiveJobDetail key={job.id} job={job} refetch={refetch} />
            : <PastJobDetail job={job} />
          }
        </div>
      </div>
    </>
  )
}

// ── Main board page ───────────────────────────────────────────────────────────

export default function PipelineBoardPage() {
  const { jobs, activeJobId, loading, refetch } = useJobBoard(2000)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [runBusy, setRunBusy] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [boardTab, setBoardTab] = useState<'carousel' | 'reel' | 'motion_deck'>('carousel')

  const today = todayDateStr()
  // Everything that is not a reel or motion deck, so jobs in older formats stay visible.
  const carouselJobs   = jobs.filter(j => j.format !== 'reel' && j.format !== 'motion_deck')
  const reelJobs       = jobs.filter(j => j.format === 'reel')
  const motionDeckJobs = jobs.filter(j => j.format === 'motion_deck')
  const activeTabJobs  = boardTab === 'reel' ? reelJobs : boardTab === 'motion_deck' ? motionDeckJobs : carouselJobs
  const activeColumns  = boardTab === 'reel' ? REEL_COLUMNS : boardTab === 'motion_deck' ? MOTION_DECK_COLUMNS : COLUMNS
  const hasJobToday    = carouselJobs.some(j => j.date === today && (j.format ?? 'carousel') === 'carousel')

  const boardColumns = activeColumns.map(col => ({
    ...col,
    jobs: activeTabJobs.filter(j => getJobColumn(j) === col.id),
  }))

  const selectedJob = selectedJobId ? jobs.find(j => j.id === selectedJobId) ?? null : null
  const selectedIsActive = selectedJob
    ? (selectedJob.id === activeJobId || selectedJob.status === 'running' || selectedJob.status === 'awaiting_approval')
    : false

  // Close drawer if selected job disappears (e.g. archived)
  useEffect(() => {
    if (selectedJobId && !jobs.find(j => j.id === selectedJobId)) {
      setSelectedJobId(null)
    }
  }, [jobs, selectedJobId])

  async function handleRunNow() {
    setRunBusy(true)
    setRunError(null)
    try {
      await api.runNow()
      await refetch()
    } catch (e) {
      setRunError(e instanceof Error ? e.message : 'Failed to start')
    } finally {
      setRunBusy(false)
    }
  }

  function handleCardClick(job: Job) {
    setSelectedJobId(prev => prev === job.id ? null : job.id)
  }

  function handleCardDelete(jobId: string) {
    if (selectedJobId === jobId) setSelectedJobId(null)
    refetch()
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  const publishedCount = activeTabJobs.filter(j => j.publishResult && !isPublishResultBlocked(j.publishResult)).length

  return (
    <div className="animate-fade-in">
      {/* Board header */}
      <div className="px-6 py-5 border-b border-zinc-100">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400 mb-0.5">Pipeline Board</p>
            <div className="flex items-baseline gap-3">
              <h1 className="text-[20px] font-black tracking-tight text-black">
                {activeTabJobs.length}{' '}
                {boardTab === 'reel'
                  ? activeTabJobs.length === 1 ? 'reel' : 'reels'
                  : boardTab === 'motion_deck'
                  ? activeTabJobs.length === 1 ? 'motion deck' : 'motion decks'
                  : activeTabJobs.length === 1 ? 'deck' : 'decks'}
              </h1>
              {publishedCount > 0 && (
                <span className="text-[12px] text-zinc-400">{publishedCount} published</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* Carousel / Reel / Motion Deck tab toggle */}
            <div className="flex items-center rounded-full border border-zinc-200 p-0.5 bg-white">
              {(['carousel', 'reel', 'motion_deck'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => { setBoardTab(tab); setSelectedJobId(null) }}
                  className={`px-3 py-1 text-[11px] font-bold rounded-full transition-all ${
                    boardTab === tab ? 'bg-black text-white' : 'text-zinc-400 hover:text-black'
                  }`}
                >
                  {tab === 'carousel' ? 'Carousel' : tab === 'reel' ? 'Reel' : 'Motion Deck'}
                </button>
              ))}
            </div>
            {runError && <span className="text-[11px] text-red-500 font-medium">{runError}</span>}
            {boardTab === 'carousel' && !hasJobToday && (
              <button
                onClick={handleRunNow}
                disabled={runBusy}
                className="flex items-center gap-1.5 px-4 py-2 bg-black text-white text-[12px] font-bold rounded-full hover:bg-zinc-800 disabled:opacity-40 transition-colors"
              >
                <Play size={10} fill="white" strokeWidth={0} />
                {runBusy ? 'Starting…' : "Run Today's Deck"}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Seedance info row — Reel tab only */}
      {boardTab === 'reel' && (
        <div className="px-6 py-2.5 border-b border-zinc-100 flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-300">Rendered via</span>
          <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">Seedance 2.0</span>
          <span className="text-[9px] text-zinc-300">· video + image pipeline · 9:16</span>
        </div>
      )}

      {/* Narration info row — Motion Deck tab only */}
      {boardTab === 'motion_deck' && (
        <div className="px-6 py-2.5 border-b border-zinc-100 flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-300">Narrated via</span>
          <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">ElevenLabs</span>
          <span className="text-[9px] text-zinc-300">· static/scroll/cta scene video · 9:16</span>
        </div>
      )}

      {/* Columns */}
      <div className="flex gap-5 px-6 py-5 pb-12 overflow-x-auto min-h-[calc(100vh-200px)]">
        {boardTab === 'reel' && reelJobs.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <p className="text-[13px] font-bold text-zinc-300">No reel jobs yet</p>
              <p className="text-[11px] text-zinc-200 mt-1">Create a job and choose Reel Carousel at Gate 1</p>
            </div>
          </div>
        ) : boardTab === 'motion_deck' && motionDeckJobs.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <p className="text-[13px] font-bold text-zinc-300">No motion deck jobs yet</p>
              <p className="text-[11px] text-zinc-200 mt-1">Create a job and choose Motion Deck at Gate 1</p>
            </div>
          </div>
        ) : (
          boardColumns.map(col => (
            <BoardColumn
              key={col.id}
              column={col}
              jobs={col.jobs}
              activeJobId={activeJobId}
              selectedJobId={selectedJobId}
              onCardClick={handleCardClick}
              onCardDelete={handleCardDelete}
              showRunCTA={boardTab === 'carousel' && col.id === 1 && !hasJobToday}
              onRunNow={handleRunNow}
              runBusy={runBusy}
              refetch={refetch}
            />
          ))
        )}
      </div>

      {/* Card drawer */}
      {selectedJob && (
        <CardDrawer
          job={selectedJob}
          isActive={selectedIsActive}
          refetch={refetch}
          onClose={() => setSelectedJobId(null)}
        />
      )}

    </div>
  )
}
