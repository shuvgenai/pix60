'use client'

import { useState, useEffect, useCallback } from 'react'
import { Save, Copy } from 'lucide-react'
import { api } from '@/lib/api-client'

function cn(...c: (string | boolean | undefined | null)[]) {
  return c.filter(Boolean).join(' ')
}

const FILE_MAP = {
  Soul:     'SOUL.md',
  Tools:    'TOOLS.md',
  Identity: 'IDENTITY.md',
  Rules:    'AGENTS.md',
  Memory:   'MEMORY.md',
} as const

type Tab = keyof typeof FILE_MAP

const TABS = Object.keys(FILE_MAP) as Tab[]

const TAB_DESC: Record<Tab, string> = {
  Soul:     'System prompt — personality, voice, values, constraints. Your primary lever.',
  Tools:    'Allow-listed tools this agent may call. Edit the markdown list to restrict or expand.',
  Identity: 'Display name, emoji, role. One-line purpose statement.',
  Rules:    'Auto vs ask-first behavior. Step procedures and edge cases.',
  Memory:   'Persistent facts this agent always knows. Optional.',
}

interface AgentMeta {
  id: string
  num: string
  name: string
  role: string
  emoji: string
  tools: string[]
  soul: string
}

export default function StudioPage() {
  const [agents, setAgents] = useState<AgentMeta[]>([])
  const [selected, setSelected] = useState<AgentMeta | null>(null)
  const [tab, setTab] = useState<Tab>('Soul')
  // files: { 'SOUL.md': '...', 'TOOLS.md': '...', ... }
  const [files, setFiles] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [loadingAgents, setLoadingAgents] = useState(true)

  // Load agent list
  useEffect(() => {
    api.listAgents()
      .then((data) => {
        const typed = data as { agents: AgentMeta[] }
        setAgents(typed.agents)
        if (typed.agents.length > 0) setSelected(typed.agents[0])
      })
      .catch(console.error)
      .finally(() => setLoadingAgents(false))
  }, [])

  // Load config files when agent changes
  const loadFiles = useCallback(async (agentId: string) => {
    setLoadingFiles(true)
    setDirty(new Set())
    try {
      const data = await api.getAgent(agentId) as { id: string; config: Record<string, string> }
      setFiles(data.config)
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingFiles(false)
    }
  }, [])

  useEffect(() => {
    if (selected) loadFiles(selected.id)
  }, [selected, loadFiles])

  function updateFile(filename: string, value: string) {
    setFiles(f => ({ ...f, [filename]: value }))
    setDirty(d => new Set([...d, filename]))
    setSaved(false)
  }

  async function handleSave() {
    if (!selected || dirty.size === 0) return
    setSaving(true)
    try {
      const payload: Record<string, string> = {}
      dirty.forEach(f => { payload[f] = files[f] })
      await api.updateAgent(selected.id, payload)
      setDirty(new Set())
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      console.error(err)
    } finally {
      setSaving(false)
    }
  }

  function selectAgent(agent: AgentMeta) {
    if (dirty.size > 0 && !confirm('Unsaved changes — discard?')) return
    setSelected(agent)
    setTab('Soul')
    setSaved(false)
  }

  const currentFile = FILE_MAP[tab]
  const currentContent = files[currentFile] ?? ''

  return (
    <div className="p-6 md:p-8 max-w-[1100px] mx-auto animate-fade-in">

      {/* Header */}
      <div className="mb-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#86868B] mb-1">Configure</p>
        <h1 className="text-2xl font-black text-[#1D1D1F] tracking-tight">Agent Studio</h1>
        <p className="text-[13px] text-[#86868B] mt-0.5">Edit each agent&apos;s Soul, Tools, Identity, and Rules.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[220px,1fr] gap-5">

        {/* ─ Agent list ─ */}
        <div className="space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#86868B] px-1 mb-2">Agents</p>

          {loadingAgents ? (
            <div className="flex justify-center py-8">
              <div className="w-5 h-5 border-2 border-[#1D1D1F] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            agents.map(agent => {
              const active = selected?.id === agent.id
              return (
                <button key={agent.id} onClick={() => selectAgent(agent)}
                  className={cn(
                    'flex items-center gap-3 w-full px-3 py-2.5 rounded-2xl text-left transition-all',
                    active
                      ? 'bg-[#1D1D1F] text-white shadow-[0_2px_8px_rgba(0,0,0,0.2)]'
                      : 'text-[#86868B] hover:bg-white hover:text-[#1D1D1F] hover:shadow-[0_1px_4px_rgba(0,0,0,0.06)]'
                  )}>
                  <span className="text-base leading-none shrink-0">{agent.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <p className={cn('text-[13px] font-semibold truncate', active ? 'text-white' : 'text-[#1D1D1F]')}>
                      {agent.name} Agent
                    </p>
                    <p className={cn('text-[10px] truncate', active ? 'text-white/50' : 'text-[#86868B]')}>
                      {agent.role}
                    </p>
                  </div>
                  <span className={cn('text-[9px] font-mono shrink-0', active ? 'text-white/40' : 'text-[#C7C7CC]')}>
                    {agent.num}
                  </span>
                </button>
              )
            })
          )}
        </div>

        {/* ─ Editor ─ */}
        {selected ? (
          <div className="bg-white rounded-3xl shadow-[0_2px_20px_rgba(0,0,0,0.06)] border border-black/[0.04] overflow-hidden">

            {/* Agent header */}
            <div className="flex items-center justify-between px-6 py-5 border-b border-black/[0.04]">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 bg-[#F5F5F7] rounded-2xl flex items-center justify-center text-xl">
                  {selected.emoji}
                </div>
                <div>
                  <h2 className="text-[15px] font-bold text-[#1D1D1F]">{selected.name} Agent</h2>
                  <p className="text-[11px] text-[#86868B]">{selected.role} · {selected.num}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {dirty.size > 0 && (
                  <span className="text-[10px] font-medium text-orange-500 bg-orange-50 border border-orange-200 px-2.5 py-1 rounded-full">
                    {dirty.size} unsaved
                  </span>
                )}
                <button
                  onClick={() => {
                    const dup = { ...selected, id: `${selected.id}-copy` }
                    setAgents(a => [...a, dup])
                    setSelected(dup)
                  }}
                  className="flex items-center gap-1.5 text-[12px] text-[#86868B] bg-[#F5F5F7] border border-black/[0.06] px-3.5 py-1.5 rounded-full hover:border-black/15 transition-all"
                >
                  <Copy size={11} /> Duplicate
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving || dirty.size === 0}
                  className={cn(
                    'flex items-center gap-1.5 text-[12px] font-semibold px-4 py-1.5 rounded-full transition-all shadow-[0_1px_3px_rgba(0,0,0,0.1)]',
                    saved ? 'bg-[#F5F5F7] text-[#86868B]' :
                    dirty.size === 0 ? 'bg-[#F5F5F7] text-[#C7C7CC] cursor-not-allowed' :
                    'bg-[#1D1D1F] text-white hover:bg-black'
                  )}
                >
                  {saved ? (
                    <><svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M1.5 5.5L4 8L9.5 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg> Saved</>
                  ) : saving ? (
                    'Saving…'
                  ) : (
                    <><Save size={11} /> Save</>
                  )}
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-0 px-6 border-b border-black/[0.04]">
              {TABS.map(t => (
                <button key={t} onClick={() => setTab(t)}
                  className={cn(
                    'text-[13px] font-medium py-4 mr-6 border-b-2 transition-colors relative',
                    tab === t ? 'border-[#1D1D1F] text-[#1D1D1F]' : 'border-transparent text-[#86868B] hover:text-[#1D1D1F]'
                  )}>
                  {t}
                  {dirty.has(FILE_MAP[t]) && (
                    <span className="absolute -top-0.5 -right-2 w-1.5 h-1.5 bg-orange-400 rounded-full" />
                  )}
                </button>
              ))}
            </div>

            {/* Tab content */}
            <div className="p-6">
              {loadingFiles ? (
                <div className="flex justify-center py-16">
                  <div className="w-6 h-6 border-2 border-[#1D1D1F] border-t-transparent rounded-full animate-spin" />
                </div>
              ) : (
                <div>
                  <p className="text-[12px] text-[#86868B] leading-relaxed mb-4">{TAB_DESC[tab]}</p>
                  <textarea
                    key={`${selected.id}-${tab}`}
                    value={currentContent}
                    onChange={e => updateFile(currentFile, e.target.value)}
                    rows={tab === 'Identity' ? 8 : 14}
                    spellCheck={false}
                    className="w-full text-[13px] font-mono text-[#1D1D1F] bg-[#F5F5F7] rounded-2xl p-4 resize-none focus:outline-none focus:ring-2 focus:ring-[#1D1D1F]/10 transition-all leading-relaxed border border-black/[0.05]"
                  />
                  <div className="flex items-center justify-between mt-3">
                    <p className="text-[10px] font-mono text-[#C7C7CC]">
                      {currentFile} · {currentContent.length} chars
                      {dirty.has(currentFile) && <span className="text-orange-400 ml-2">● unsaved</span>}
                    </p>
                    <button
                      onClick={handleSave}
                      disabled={!dirty.has(currentFile) || saving}
                      className="text-[11px] text-[#86868B] hover:text-[#1D1D1F] transition-colors font-medium disabled:opacity-30"
                    >
                      Save this file →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-black/[0.04] flex items-center justify-center py-24">
            <p className="text-[13px] text-[#C7C7CC]">Select an agent to edit</p>
          </div>
        )}
      </div>
    </div>
  )
}
