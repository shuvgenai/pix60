'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { chunkForSpeech, markdownToSpeech } from '@/lib/blog/speech-text'
import { pickVoice } from '@/lib/blog/voice-pick'

const ACCENTS = [
  { lang: 'en-US', label: 'American' },
  { lang: 'en-GB', label: 'British' },
  { lang: 'en-IN', label: 'Indian' },
] as const
const SPEEDS = [0.9, 1, 1.25, 1.5]
const STORAGE_KEY = 'blog-listen-accent'

type Status = 'idle' | 'playing' | 'paused'

/** "Listen to this article" using the visitor's own browser voices (free; no audio is stored). */
export default function ListenPlayer({ title, bodyMd }: { title: string; bodyMd: string }) {
  const [supported, setSupported] = useState(false)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [accent, setAccent] = useState<string>('en-US')
  const [rate, setRate] = useState(1)
  const [status, setStatus] = useState<Status>('idle')

  const chunks = useMemo(() => chunkForSpeech(markdownToSpeech(title, bodyMd)), [title, bodyMd])
  const index = useRef(0)
  const run = useRef(0) // bumps on every (re)start/stop so stale utterance callbacks are ignored

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    setSupported(true)
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved && ACCENTS.some(a => a.lang === saved)) setAccent(saved)
    } catch { /* storage blocked: keep default */ }

    const load = () => setVoices(window.speechSynthesis.getVoices())
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    const stopSpeech = () => window.speechSynthesis.cancel()
    window.addEventListener('beforeunload', stopSpeech)
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', load)
      window.removeEventListener('beforeunload', stopSpeech)
      // `run` is a plain counter, not a DOM ref: bumping the latest value on unmount is intended.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      run.current++
      window.speechSynthesis.cancel()
    }
  }, [])

  const picked = useMemo(() => pickVoice(voices, accent), [voices, accent])

  const speakFrom = useCallback((start: number, lang: string, speed: number) => {
    const synth = window.speechSynthesis
    const myRun = ++run.current
    synth.cancel()
    synth.resume() // Chrome stays paused after cancel(); without this a change made while paused is silent
    index.current = start
    const { voice } = pickVoice(synth.getVoices(), lang)

    const next = () => {
      if (run.current !== myRun) return
      if (index.current >= chunks.length) {
        setStatus('idle')
        index.current = 0
        return
      }
      const u = new SpeechSynthesisUtterance(chunks[index.current])
      u.lang = lang
      u.rate = speed
      if (voice) u.voice = voice
      u.onend = () => {
        if (run.current !== myRun) return
        index.current++
        next()
      }
      u.onerror = () => {
        if (run.current !== myRun) return
        setStatus('idle')
      }
      synth.speak(u)
    }
    setStatus('playing')
    next()
  }, [chunks])

  function play() {
    if (status === 'paused') {
      window.speechSynthesis.resume()
      setStatus('playing')
      return
    }
    speakFrom(0, accent, rate)
  }
  function pause() {
    window.speechSynthesis.pause()
    setStatus('paused')
  }
  function stop() {
    run.current++
    window.speechSynthesis.cancel()
    index.current = 0
    setStatus('idle')
  }
  function changeAccent(lang: string) {
    setAccent(lang)
    try { window.localStorage.setItem(STORAGE_KEY, lang) } catch { /* ignore */ }
    if (status !== 'idle') speakFrom(index.current, lang, rate)
  }
  function changeRate(r: number) {
    setRate(r)
    if (status !== 'idle') speakFrom(index.current, accent, r)
  }

  if (!supported || chunks.length === 0) return null

  const accentLabel = ACCENTS.find(a => a.lang === accent)?.label ?? accent
  const sel = 'text-xs border border-neutral-200 rounded-lg px-2 py-1.5 bg-white text-neutral-700'

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-neutral-100 px-4 py-3 mb-8" aria-label="Listen to this article">
      <button
        type="button"
        onClick={status === 'playing' ? pause : play}
        className="inline-flex items-center gap-2 text-sm font-semibold bg-black text-white rounded-full px-4 py-2"
      >
        <span aria-hidden="true">{status === 'playing' ? '❚❚' : '▶'}</span>
        {status === 'playing' ? 'Pause' : status === 'paused' ? 'Resume' : 'Listen'}
      </button>
      {status !== 'idle' && (
        <button type="button" onClick={stop} className="text-sm text-neutral-500 hover:text-black">Stop</button>
      )}
      <select className={sel} value={accent} onChange={e => changeAccent(e.target.value)} aria-label="Voice accent">
        {ACCENTS.map(a => <option key={a.lang} value={a.lang}>{a.label}</option>)}
      </select>
      <select className={sel} value={rate} onChange={e => changeRate(Number(e.target.value))} aria-label="Speed">
        {SPEEDS.map(s => <option key={s} value={s}>{s}×</option>)}
      </select>
      {voices.length > 0 && (!picked.voice || !picked.exact) && (
        <p className="w-full text-[11px] text-neutral-400">
          {picked.voice
            ? `No female ${accentLabel} voice on this device, using “${picked.voice.name}”.`
            : `No ${accentLabel} voice on this device, using the default voice.`}
        </p>
      )}
    </div>
  )
}
