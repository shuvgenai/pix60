'use client'

import { useCallback, useEffect, useState } from 'react'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import type { Job } from '@/lib/schemas'
import type { SafetyReport } from '@/lib/eval-types'
import { api } from '@/lib/api-client'

// The page can show two panels for one job; this keeps them in step after a confirm.
const CONFIRMED_EVENT = 'safety-confirmed'

// A job that has not reached the Caption step yet: it cannot publish, but nothing is wrong.
const isWaiting = (r: SafetyReport) =>
  r.findings.length === 1 && r.findings[0].rule === 'unreadable' && r.findings[0].where === 'caption'

function headline(r: SafetyReport) {
  if (isWaiting(r)) return 'Safety: waiting for caption'
  if (r.status === 'blocked') return 'Safety: publishing blocked'
  if (r.status === 'needs-confirm') return r.confirmed ? 'Safety: confirmed for this text' : 'Safety: confirm before publishing'
  return r.status === 'warn' ? 'Safety: warnings' : 'Safety: clear'
}

export function SafetyPanel({ job, compact = false }: { job: Job; compact?: boolean }) {
  const [report, setReport] = useState<SafetyReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Re-check whenever anything that gets published changes.
  const version = JSON.stringify([job.caption, job.slides, job.reelSlots, job.motionScenes, job.status])

  const load = useCallback(async () => {
    try {
      setReport(await api.getSafety(job.id))
      setError(null)
    } catch {
      setReport(null)
      setError('Safety check unavailable')
    }
  }, [job.id])

  useEffect(() => {
    load()
    window.addEventListener(CONFIRMED_EVENT, load)
    return () => window.removeEventListener(CONFIRMED_EVENT, load)
  }, [load, version])

  if (!report) return error ? <p className="text-[11px] text-zinc-500">{error}</p> : null

  const lines = report.findings.map(f => `${f.label} in ${f.where}${f.sample ? `: ${f.sample}` : ''}`)
  const needsConfirm = report.status === 'needs-confirm' && !report.confirmed
  const strong = (report.status === 'blocked' && !isWaiting(report)) || needsConfirm
  const Icon = report.status === 'clear' ? ShieldCheck : ShieldAlert

  async function confirmAnyway() {
    if (!report || !confirm(`Publish anyway?\n\n${lines.join('\n')}`)) return
    try {
      await api.confirmSafety(job.id, report.hash)
      window.dispatchEvent(new Event(CONFIRMED_EVENT))
    } catch (e) {
      await load()
      setError(e instanceof Error ? e.message : 'Could not confirm')
    }
  }

  const button = needsConfirm && (
    <button onClick={confirmAnyway} className="text-[11px] font-bold underline text-black shrink-0">
      Publish anyway
    </button>
  )

  if (compact) {
    return (
      <div className="flex items-center gap-2" title={[...lines, error].filter(Boolean).join('\n') || undefined}>
        <span className={`flex items-center gap-1.5 text-[11px] font-semibold rounded-lg px-3 py-1.5 border ${strong ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]' : 'bg-white text-[#1D1D1F] border-black/10'}`}>
          <Icon size={10} strokeWidth={2.5} />
          {headline(report)}
        </span>
        {button}
      </div>
    )
  }

  return (
    <div className={`rounded-xl border px-4 py-3 ${strong ? 'border-black' : 'border-zinc-200'}`}>
      <div className="flex items-center gap-2">
        <Icon size={14} strokeWidth={2.5} className="text-black shrink-0" />
        <p className="text-[13px] font-bold text-black flex-1">{headline(report)}</p>
        {button}
      </div>
      {lines.map(line => (
        <p key={line} className="text-[11px] text-zinc-500 mt-1 break-all">{line}</p>
      ))}
      {error && <p className="text-[11px] text-zinc-500 mt-1">{error}</p>}
    </div>
  )
}
