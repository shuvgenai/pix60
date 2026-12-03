'use client'

import { usePipeline } from '@/hooks/usePipeline'
import { api } from '@/lib/api-client'
import { useState } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'

const ENV_KEYS = [
  { key: 'ANTHROPIC_API_KEY',   label: 'Anthropic (Claude)',   required: true,  use: 'Topics · Script · Caption · QA' },
  { key: 'OPENAI_API_KEY',      label: 'OpenAI (GPT Image)',   required: false, use: 'Slide image generation' },
  { key: 'RECRAFT_API_KEY',     label: 'Recraft',              required: false, use: 'Brand-quality slide images' },
  { key: 'PERPLEXITY_API_KEY',  label: 'Perplexity Sonar',    required: false, use: 'Live web research' },
  { key: 'META_ACCESS_TOKEN',   label: 'Meta Access Token',    required: false, use: 'Instagram publishing' },
  { key: 'META_IG_USER_ID',     label: 'Instagram User ID',    required: false, use: 'Instagram publishing' },
  { key: 'YOUTUBE_API_KEY',     label: 'YouTube Data API',     required: false, use: 'YouTube trend research' },
  { key: 'GOOGLE_SEARCH_API_KEY', label: 'Google Search',     required: false, use: 'Asset image sourcing' },
]

const AGENT_LIST = [
  { id: '01', name: 'Schedule',    role: 'Triggers the daily pipeline run' },
  { id: '02', name: 'Research',    role: 'Scans web, YouTube, social for trends' },
  { id: '03', name: 'Topics',      role: 'Ranks and scores top 3 carousel ideas' },
  { id: '04', name: 'Asset Builder', role: 'Prepares brand assets and images' },
  { id: '05', name: 'Content',     role: 'Writes SEO carousel content for selected topic' },
  { id: '06', name: 'Composer',    role: 'Binds slides to assets and prompts' },
  { id: '07', name: 'Slide Design', role: 'Generates slide images via AI' },
  { id: '08', name: 'Caption',     role: 'Writes caption + 20-25 hashtags' },
  { id: '09', name: 'QA',          role: 'Validates brand, copy, and constraints' },
  { id: '10', name: 'Publisher',   role: 'Posts to Instagram via Meta Graph API' },
]

export default function SystemPage() {
  const { pipeline, job, refetch } = usePipeline(0)
  const [resetting, setResetting] = useState(false)

  async function resetPipeline() {
    if (!confirm('Stop active job and clear pipeline state?')) return
    setResetting(true)
    try {
      await api.stopSchedule('stop')
      await api.stopSchedule('resume')
      refetch()
    } finally {
      setResetting(false)
    }
  }

  const schedule = pipeline?.schedule

  return (
    <div className="p-6 md:p-8 max-w-3xl mx-auto space-y-6 animate-fade-in">

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#86868B] mb-1">System</p>
        <h1 className="text-2xl font-black text-[#1D1D1F] tracking-tight">Configuration & Status</h1>
      </div>

      {/* Pipeline state */}
      <div className="bg-white rounded-3xl border border-black/[0.06] shadow-[0_2px_16px_rgba(0,0,0,0.05)] p-6">
        <div className="flex items-center justify-between mb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#86868B]">Pipeline</p>
          <button onClick={() => refetch()}
            className="flex items-center gap-1.5 text-[11px] text-[#86868B] hover:text-[#1D1D1F] transition-colors">
            <RefreshCw size={11} />
            Refresh
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: 'Status',       value: job?.status ?? 'idle' },
            { label: 'Active Job',   value: pipeline?.activeJobId ?? '—' },
            { label: 'Schedule',     value: schedule?.mode ?? '—' },
            { label: 'Start Time',   value: schedule?.time ? `${schedule.time} daily` : '—' },
            { label: 'End Time',     value: schedule?.endTime ?? '—' },
            { label: 'Next Run',     value: schedule?.nextRun ?? '—' },
            { label: 'Last Run',     value: pipeline?.lastRun ? new Date(pipeline.lastRun).toLocaleString() : '—' },
            { label: 'Current Gate', value: job?.currentGate ? `Gate ${job.currentGate}` : '—' },
          ].map(({ label, value }) => (
            <div key={label} className="bg-[#F5F5F7] rounded-2xl p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#86868B] mb-1">{label}</p>
              <p className="text-[13px] font-semibold text-[#1D1D1F] truncate">{value}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 pt-4 border-t border-black/[0.05]">
          <button onClick={resetPipeline} disabled={resetting}
            className="text-[12px] font-medium text-red-500 hover:text-red-600 transition-colors disabled:opacity-40">
            {resetting ? 'Resetting…' : 'Reset pipeline state'}
          </button>
        </div>
      </div>

      {/* API Keys */}
      <div className="bg-white rounded-3xl border border-black/[0.06] shadow-[0_2px_16px_rgba(0,0,0,0.05)] p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#86868B] mb-5">API Keys</p>
        <div className="space-y-2">
          {ENV_KEYS.map(({ key, label, required, use }) => {
            // Can't read server env from client — show as "check .env.local"
            return (
              <div key={key} className="flex items-center gap-3 py-2.5 border-b border-black/[0.04] last:border-0">
                <AlertCircle size={13} className="text-[#C7C7CC] shrink-0" strokeWidth={2} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[#1D1D1F]">{label}</span>
                    {required && (
                      <span className="text-[9px] font-black uppercase tracking-widest bg-[#1D1D1F] text-white px-1.5 py-0.5 rounded-full">Required</span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#86868B] mt-0.5 font-mono">{key}</p>
                  <p className="text-[11px] text-[#86868B]">{use}</p>
                </div>
              </div>
            )
          })}
        </div>
        <p className="text-[11px] text-[#C7C7CC] mt-4">
          Keys are stored in <span className="font-mono">.env.local</span> — never committed to git.
          Edit the file to add or rotate keys, then restart the server.
        </p>
      </div>

      {/* Agent roster */}
      <div className="bg-white rounded-3xl border border-black/[0.06] shadow-[0_2px_16px_rgba(0,0,0,0.05)] p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#86868B] mb-5">10-Agent Pipeline</p>
        <div className="space-y-1">
          {AGENT_LIST.map(agent => {
            const liveAgent = job?.agents.find(a => a.id === Number(agent.id))
            const status = liveAgent?.status ?? 'queued'
            return (
              <div key={agent.id} className="flex items-center gap-3 py-2.5 border-b border-black/[0.04] last:border-0">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-[10px] font-black shrink-0
                  ${status === 'done'               ? 'bg-[#1D1D1F] text-white' :
                    status === 'running'            ? 'bg-[#1D1D1F] text-white animate-pulse' :
                    status === 'awaiting_approval'  ? 'bg-[#1D1D1F] text-white' :
                    status === 'failed'             ? 'bg-red-100 text-red-500' :
                    'bg-[#F5F5F7] text-[#C7C7CC]'}`}>
                  {agent.id}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-[#1D1D1F]">{agent.name}</p>
                  <p className="text-[11px] text-[#86868B]">{agent.role}</p>
                </div>
                <span className={`text-[10px] font-semibold uppercase tracking-widest shrink-0
                  ${status === 'done' ? 'text-[#1D1D1F]' :
                    status === 'running' ? 'text-[#1D1D1F]' :
                    status === 'failed' ? 'text-red-500' :
                    status === 'awaiting_approval' ? 'text-[#86868B]' :
                    'text-[#C7C7CC]'}`}>
                  {status}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Version */}
      <div className="flex items-center justify-between py-2 text-[11px] text-[#C7C7CC]">
        <span>Pix60 v2.2 · Next.js 15</span>
      </div>

    </div>
  )
}
