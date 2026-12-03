'use client'

import { useEffect, useRef, useState } from 'react'
import { CLAP_CAP as CAP, formatClaps } from '@/lib/blog/clap-math'

interface Props {
  brand: string
  slug: string
  initialTotal: number
  initialMine: number
}

/** Medium-style clap: tap to add (up to 50 per visitor). Optimistic, reconciled with the server. */
export default function ClapButton({ brand, slug, initialTotal, initialMine }: Props) {
  const [total, setTotal] = useState(initialTotal)
  const [mine, setMine] = useState(initialMine)
  const [pop, setPop] = useState(false)
  const pending = useRef(0)

  // The post page shows two buttons; keep their counts in sync.
  useEffect(() => {
    const onSync = (e: Event) => {
      const d = (e as CustomEvent<{ slug: string; total: number; mine: number }>).detail
      if (d.slug === slug) { setTotal(d.total); setMine(d.mine) }
    }
    window.addEventListener('blog-clap-sync', onSync)
    return () => window.removeEventListener('blog-clap-sync', onSync)
  }, [slug])
  const broadcast = (t: number, m: number) =>
    window.dispatchEvent(new CustomEvent('blog-clap-sync', { detail: { slug, total: t, mine: m } }))

  async function clap() {
    if (mine >= CAP) return
    const nextTotal = total + 1
    const nextMine = mine + 1
    setMine(nextMine)
    setTotal(nextTotal)
    broadcast(nextTotal, nextMine)
    setPop(true)
    setTimeout(() => setPop(false), 180)
    pending.current++
    try {
      const res = await fetch('/api/blog/clap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand, slug }),
      })
      const data = (await res.json()) as { total?: number; mine?: number }
      if (!res.ok || typeof data.total !== 'number' || typeof data.mine !== 'number') throw new Error('bad response')
      // Only reconcile once every in-flight clap has answered, so fast taps don't flicker.
      if (--pending.current === 0) {
        setTotal(data.total)
        setMine(data.mine)
        broadcast(data.total, data.mine)
      }
    } catch {
      pending.current--
      const backTotal = Math.max(0, nextTotal - 1)
      const backMine = Math.max(0, nextMine - 1)
      setTotal(backTotal)
      setMine(backMine)
      broadcast(backTotal, backMine)
    }
  }

  const done = mine >= CAP
  return (
    <button
      type="button"
      onClick={clap}
      disabled={done}
      aria-label={done ? `You clapped ${CAP} times` : 'Clap for this article'}
      title={done ? 'Thanks! You reached the clap limit.' : 'Clap'}
      className="inline-flex items-center gap-2 text-sm text-neutral-600 hover:text-black disabled:cursor-default"
    >
      <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill={mine > 0 ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`transition-transform duration-150 ${pop ? 'scale-125' : 'scale-100'} ${mine > 0 ? 'text-black' : ''}`}
        aria-hidden="true"
      >
        <path d="M7 11V6.5a1.5 1.5 0 0 1 3 0V10m0-4.5v-1a1.5 1.5 0 0 1 3 0V10m0-4a1.5 1.5 0 0 1 3 0v6m0-3.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1.5a6 6 0 0 1-5-2.7L3.7 14.6a1.5 1.5 0 0 1 2.4-1.8L7 14" />
      </svg>
      <span className="tabular-nums">{formatClaps(total)}</span>
      {mine > 0 && <span className="text-xs text-neutral-400 tabular-nums">(you {mine})</span>}
    </button>
  )
}
