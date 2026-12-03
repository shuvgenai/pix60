'use client'

import React, { useState, useEffect } from 'react'
import type { Job } from '@/lib/schemas'
import { api } from '@/lib/api-client'

interface Props {
  job: Job
  onClose: () => void
  /** Called after a successful save (schedule, reschedule, or cancel). Parent refetches + closes. */
  onSaved: () => void
}

function toLocalParts(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '' }
  const d = new Date(iso)
  if (isNaN(d.getTime())) return { date: '', time: '' }
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  }
}

export function SchedulePublishModal({ job, onClose, onSaved }: Props) {
  const isScheduled = !!job.scheduledPublishAt
  const initial = toLocalParts(job.scheduledPublishAt)
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const parts = toLocalParts(job.scheduledPublishAt)
    setDate(parts.date)
    setTime(parts.time)
  }, [job.scheduledPublishAt])

  function combinedDate(): Date | null {
    if (!date || !time) return null
    const [y, mo, d] = date.split('-').map(Number)
    const [h, mi] = time.split(':').map(Number)
    const dt = new Date(y, mo - 1, d, h, mi, 0, 0)
    return isNaN(dt.getTime()) ? null : dt
  }

  const chosen = combinedDate()
  const isFuture = !!chosen && chosen.getTime() > Date.now()
  const canSchedule = !!date && !!time && isFuture

  async function handleSchedule() {
    if (!chosen) return
    setSaving(true)
    setError(null)
    try {
      await api.updateJob(job.id, { scheduledPublishAt: chosen.toISOString() })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save schedule')
    } finally {
      setSaving(false)
    }
  }

  async function handleCancelSchedule() {
    setSaving(true)
    setError(null)
    try {
      await api.updateJob(job.id, { scheduledPublishAt: null })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to cancel schedule')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-sm bg-white rounded-2xl border border-zinc-200 shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 pt-6">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-zinc-400">Schedule Publish</p>
          <h2 className="text-[18px] font-black tracking-tight mt-1 leading-snug">
            {isScheduled ? 'Reschedule publish' : 'Pick a publish time'}
          </h2>
          <p className="text-[12px] text-zinc-400 mt-1 leading-snug">
            Auto-publishes to Instagram at the chosen local time. You can still publish manually anytime before then.
          </p>
        </div>

        <div className="px-6 py-5 space-y-3">
          <div className="flex gap-2">
            <label className="flex-1 text-[11px] font-bold text-zinc-500">
              Date
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-[13px] font-semibold text-black"
              />
            </label>
            <label className="flex-1 text-[11px] font-bold text-zinc-500">
              Time
              <input
                type="time"
                value={time}
                onChange={e => setTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-[13px] font-semibold text-black"
              />
            </label>
          </div>

          {date && time && !isFuture && (
            <p className="text-[11px] text-red-600 leading-snug">Pick a date and time in the future.</p>
          )}
          {error && (
            <p className="text-[11px] text-red-600 leading-snug">{error}</p>
          )}
        </div>

        <div className="flex gap-2 px-6 pb-6 border-t border-zinc-100 pt-4">
          {isScheduled ? (
            <button
              onClick={handleCancelSchedule}
              disabled={saving}
              className="text-[13px] font-bold px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 transition-colors disabled:opacity-40"
            >
              Cancel schedule
            </button>
          ) : (
            <button
              onClick={onClose}
              disabled={saving}
              className="text-[13px] font-bold px-4 py-2.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-black transition-colors disabled:opacity-40"
            >
              Cancel
            </button>
          )}
          <button
            onClick={handleSchedule}
            disabled={!canSchedule || saving}
            className="flex-1 text-[13.5px] font-black py-2.5 rounded-xl bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-40"
          >
            {saving ? 'Saving…' : isScheduled ? 'Reschedule' : 'Schedule'}
          </button>
        </div>
      </div>
    </div>
  )
}
