'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard, TrendingUp, Sliders, Layers,
  ChevronLeft, ChevronRight, Play, Square, User, Film, Plus, BarChart3, Link2, Clapperboard, PenLine, Settings
} from 'lucide-react'
import { usePipeline } from '@/hooks/usePipeline'
import { api } from '@/lib/api-client'

const NAV = [
  { href: '/dashboard/create',     label: 'Create',       Icon: Plus,            exact: false },
  { href: '/dashboard/topics',     label: 'Topics',       Icon: TrendingUp,      exact: false },
  { href: '/dashboard',            label: 'Pipeline',     Icon: LayoutDashboard, exact: true  },
  { href: '/dashboard/studio',     label: 'Agent Studio', Icon: Sliders,         exact: false },
  { href: '/dashboard/carousel',   label: 'Carousel',     Icon: Layers,          exact: false },
  { href: '/dashboard/reel',       label: 'Reel',         Icon: Film,            exact: false },
  { href: '/dashboard/motion-deck', label: 'Motion Deck', Icon: Clapperboard,   exact: false },
  { href: '/dashboard/blog',       label: 'Blog',         Icon: PenLine,         exact: false },
  { href: '/dashboard/analytics',  label: 'Analytics',    Icon: BarChart3,       exact: false },
  { href: '/dashboard/profile',    label: 'Profile',      Icon: User,            exact: false },
  { href: '/connect',              label: 'Accounts',     Icon: Link2,           exact: false },
  { href: '/dashboard/settings',   label: 'Settings',     Icon: Settings,        exact: false },
]

function to12h(t: string) {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [expanded, setExpanded] = useState(true)
  const { pipeline, job, refetch } = usePipeline(4000)

  // Schedule local state — synced from pipeline
  const [scheduleOn, setScheduleOn] = useState(true)
  const [startTime, setStartTime] = useState('07:00')
  const [endTime, setEndTime] = useState('11:00')
  const [editingTime, setEditingTime] = useState(false)
  const [savingTime, setSavingTime] = useState(false)
  const [runBusy, setRunBusy] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)

  useEffect(() => {
    if (!pipeline) return
    setScheduleOn(pipeline.schedule.mode === 'auto')
    setStartTime(pipeline.schedule.time)
    if (pipeline.schedule.endTime) {
      setEndTime(pipeline.schedule.endTime)
    }
  }, [pipeline])

  const isActive = (href: string, exact: boolean) =>
    exact ? pathname === href : pathname.startsWith(href)

  async function toggleSchedule() {
    const next = !scheduleOn
    setScheduleOn(next)
    try {
      await api.stopSchedule(next ? 'resume' : 'stop')
      refetch()
    } catch {
      setScheduleOn(!next)
    }
  }

  async function saveTime() {
    setSavingTime(true)
    try {
      await api.updateSchedule(startTime, endTime)
      setEditingTime(false)
      refetch()
    } finally {
      setSavingTime(false)
    }
  }

  async function handleRunNow() {
    setRunBusy(true)
    setRunError(null)
    try {
      await api.runNow()
      await refetch()
    } catch (e) {
      setRunError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setRunBusy(false)
    }
  }

  async function handleStop() {
    try {
      await api.stopSchedule('stop')
      refetch()
    } catch {}
  }

  const isRunning = job?.status === 'running'
  const gateLabel = job?.currentGate ? `Gate ${job.currentGate}` : null
  const topicLabel = job?.topic ?? null
  const nextRun = pipeline?.schedule.nextRun

  return (
    <div className="flex h-screen bg-white overflow-hidden font-sans">

      {/* ━━━ SIDEBAR ━━━ */}
      <aside className={`flex flex-col bg-white border-r border-zinc-100
        transition-all duration-300 ease-in-out shrink-0 ${expanded ? 'w-[220px]' : 'w-[56px]'}`}>

        {/* Logo */}
        <div className={`h-14 flex items-center shrink-0 border-b border-zinc-100 ${expanded ? 'px-4' : 'justify-center'}`}>
          {expanded ? (
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="w-7 h-7 bg-black rounded-lg flex items-center justify-center group-hover:scale-95 transition-transform">
                <span className="text-white text-[10px] font-black tracking-tighter">P</span>
              </div>
              <div>
                <div className="text-[13px] font-black tracking-tight text-black leading-tight">PIX60</div>
              </div>
            </Link>
          ) : (
            <Link href="/" className="group">
              <div className="w-7 h-7 bg-black rounded-lg flex items-center justify-center group-hover:scale-95 transition-transform">
                <span className="text-white text-[10px] font-black tracking-tighter">P</span>
              </div>
            </Link>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2 py-2 space-y-0.5 overflow-y-auto">
          {NAV.map(({ href, label, Icon, exact }) => {
            const active = isActive(href, exact)
            return (
              <Link key={href} href={href} title={!expanded ? label : undefined}
                className={`flex items-center gap-2.5 rounded-lg transition-all duration-150
                  ${expanded ? 'px-3 py-2' : 'px-0 py-2 justify-center'}
                  ${active
                    ? 'bg-black text-white'
                    : 'text-zinc-400 hover:bg-zinc-50 hover:text-black'}`}>
                <Icon size={15} strokeWidth={active ? 2.5 : 2} className="shrink-0" />
                {expanded && (
                  <span className={`text-[13px] font-medium ${active ? 'text-white' : ''}`}>{label}</span>
                )}
              </Link>
            )
          })}
        </nav>

        {/* Schedule widget */}
        {expanded && (
          <div className="px-2 pb-2 shrink-0">
            <div className="bg-zinc-50 border border-zinc-100 rounded-xl p-3.5">
              {/* Header row */}
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-widest">Schedule</span>
                <button onClick={toggleSchedule} aria-label="Toggle schedule"
                  className={`relative inline-flex h-[20px] w-[36px] items-center rounded-full transition-colors duration-200
                    ${scheduleOn ? 'bg-black' : 'bg-zinc-200'}`}>
                  <span className={`inline-block h-[16px] w-[16px] transform rounded-full bg-white shadow-sm transition-transform duration-200
                    ${scheduleOn ? 'translate-x-[17px]' : 'translate-x-[2px]'}`} />
                </button>
              </div>

              {/* Status dot */}
              <div className="flex items-center gap-2 mb-2.5">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  {scheduleOn && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-black opacity-40" />}
                  <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${scheduleOn ? 'bg-black' : 'bg-zinc-300'}`} />
                </span>
                <span className={`text-[11px] font-bold ${scheduleOn ? 'text-black' : 'text-zinc-400'}`}>
                  {scheduleOn ? 'AUTO' : 'STOPPED'}
                </span>
              </div>

              {/* Time display / edit */}
              {editingTime ? (
                <div className="space-y-2">
                  <div>
                    <label className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 block mb-1">Start</label>
                    <input type="time" value={startTime}
                      onChange={e => setStartTime(e.target.value)}
                      className="w-full text-[11px] font-mono bg-white border border-zinc-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-black" />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 block mb-1">End</label>
                    <input type="time" value={endTime}
                      onChange={e => setEndTime(e.target.value)}
                      className="w-full text-[11px] font-mono bg-white border border-zinc-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-black" />
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button onClick={saveTime} disabled={savingTime}
                      className="flex-1 text-[11px] font-bold bg-black text-white rounded-lg py-1.5 disabled:opacity-50">
                      {savingTime ? '…' : 'Save'}
                    </button>
                    <button onClick={() => setEditingTime(false)}
                      className="flex-1 text-[11px] text-zinc-500 border border-zinc-200 rounded-lg py-1.5 hover:bg-white transition-colors">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setEditingTime(true)}
                  className="w-full text-left hover:bg-white rounded-lg px-2 py-1 -mx-2 transition-colors group">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[10px] text-zinc-500">
                      {to12h(startTime)} – {to12h(endTime)}
                    </span>
                    <span className="text-[9px] text-zinc-300 group-hover:text-zinc-500 transition-colors">edit</span>
                  </div>
                  {scheduleOn && nextRun && (
                    <p className="text-[9px] text-zinc-300 mt-0.5">Next: {nextRun}</p>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom: collapse toggle */}
        <div className="border-t border-black/[0.04] shrink-0">
          <button onClick={() => setExpanded(!expanded)}
            className={`w-full flex items-center justify-center text-zinc-300 hover:text-black hover:bg-zinc-50 transition-colors
              ${expanded ? 'h-9' : 'h-10'}`}>
            {expanded ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
          </button>
        </div>
      </aside>

      {/* ━━━ MAIN ━━━ */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 bg-white">

        {/* Top bar */}
        <header className="h-14 bg-white border-b border-zinc-100 flex items-center gap-4 px-6 shrink-0">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            {gateLabel && (
              <div className="flex items-center gap-1.5 bg-black text-white text-[11px] font-bold px-3 py-1.5 rounded-full shrink-0">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-50" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white" />
                </span>
                {gateLabel}
              </div>
            )}
            {isRunning && !gateLabel && (
              <div className="flex items-center gap-1.5 bg-black text-white text-[11px] font-bold px-3 py-1.5 rounded-full shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />
                Running
              </div>
            )}
            {topicLabel && (
              <span className="text-[12px] text-zinc-400 truncate hidden lg:block">{topicLabel}</span>
            )}
            {runError && (
              <span className="text-[12px] text-red-500 font-medium truncate">{runError}</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isRunning && (
              <button onClick={handleStop}
                className="flex items-center gap-1.5 text-[12px] font-medium text-black bg-white border border-zinc-200 px-3 py-1.5 rounded-full hover:border-zinc-400 transition-colors">
                <Square size={10} strokeWidth={2.5} />
                Stop
              </button>
            )}
            <button onClick={handleRunNow} disabled={runBusy || isRunning}
              className="flex items-center gap-1.5 text-[12px] font-bold text-white bg-black px-4 py-1.5 rounded-full hover:bg-zinc-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
              <Play size={10} fill="white" strokeWidth={0} />
              {runBusy ? 'Starting…' : 'Run Now'}
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
