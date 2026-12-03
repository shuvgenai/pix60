'use client'

/**
 * ReelTemplatePicker — shown at Gate 1 for Reel Carousel format.
 * Displays 4 template options. Selecting one pre-fills reelSlots.
 * The user can then further adjust slots via SlotEditor.
 */

import React from 'react'
import { ReelSlot, ReelTemplate } from '@/lib/schemas'

interface TemplateOption {
  id: ReelTemplate
  label: string
  description: string
  // Which of the 6 slot positions (0-indexed) are video
  videoPositions: number[]
}

const TEMPLATES: TemplateOption[] = [
  {
    id: 'hook',
    label: 'Hook',
    description: 'Video punch right at slide 2 — grabs attention fast.',
    videoPositions: [1],
  },
  {
    id: 'mid',
    label: 'Mid-Reel',
    description: 'Single video in the middle — rewards the swipe.',
    videoPositions: [2],
  },
  {
    id: 'triple',
    label: 'Triple Clip',
    description: 'Three video slides — high-energy, max engagement.',
    videoPositions: [1, 2, 3],
  },
  {
    id: 'showcase',
    label: 'Showcase',
    description: 'Two consecutive videos — demo or before/after.',
    videoPositions: [1, 2],
  },
]

/** Build a default ReelSlot array from a template for a given slide count. */
export function buildSlotsFromTemplate(template: ReelTemplate, slideCount: number = 6): ReelSlot[] {
  const option = TEMPLATES.find(t => t.id === template)!
  return Array.from({ length: slideCount }, (_, i) => {
    const isHeader = i === 0
    const isFooter = i === slideCount - 1
    const isVideo = !isHeader && !isFooter && option.videoPositions.includes(i)

    return {
      slideId: i + 1,
      role: (isHeader ? 'header' : isFooter ? 'footer' : isVideo ? 'video' : 'body') as ReelSlot['role'],
      mediaType: (isVideo ? 'video' : 'image') as ReelSlot['mediaType'],
      audio: isVideo,
      durationSec: 15,
      source: 'generate' as const,
    }
  })
}

interface Props {
  selected: ReelTemplate | null
  onSelect: (template: ReelTemplate, slots: ReelSlot[]) => void
  slideCount?: number
}

export function ReelTemplatePicker({ selected, onSelect, slideCount = 6 }: Props) {
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Choose a template</p>
      <div className="grid grid-cols-2 gap-2">
        {TEMPLATES.map(t => {
          const isSel = selected === t.id
          return (
            <button
              key={t.id}
              onClick={() => onSelect(t.id, buildSlotsFromTemplate(t.id, slideCount))}
              className={`text-left rounded-xl border p-3 transition-all ${
                isSel ? 'border-black bg-black text-white' : 'border-zinc-200 hover:border-zinc-400 text-black'
              }`}
            >
              <div className="flex items-center gap-2 mb-1.5">
                {/* Slot visualisation — small boxes */}
                <div className="flex gap-0.5">
                  {Array.from({ length: slideCount }, (_, i) => {
                    const isVideo = !( i === 0 || i === slideCount - 1) && t.videoPositions.includes(i)
                    return (
                      <div
                        key={i}
                        className={`w-3 h-4 rounded-[2px] ${
                          isVideo
                            ? isSel ? 'bg-white' : 'bg-black'
                            : isSel ? 'bg-white/30' : 'bg-zinc-200'
                        }`}
                      />
                    )
                  })}
                </div>
                <span className="text-[11px] font-black">{t.label}</span>
              </div>
              <p className={`text-[10px] leading-snug ${isSel ? 'text-white/70' : 'text-zinc-400'}`}>
                {t.description}
              </p>
              <p className={`text-[9px] font-bold mt-1 uppercase tracking-widest ${isSel ? 'text-white/50' : 'text-zinc-300'}`}>
                {t.videoPositions.length} video clip{t.videoPositions.length !== 1 ? 's' : ''}
              </p>
            </button>
          )
        })}
      </div>
    </div>
  )
}
