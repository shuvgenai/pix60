// Editor-picked slide background swatches. Shared between the carousel editor
// (SlideStage/SlideView) and the carousel list card, so a color picked in the
// editor renders consistently everywhere the slide preview appears.
import type { CSSProperties } from 'react'

export type BgKey = 'black' | 'ash' | 'white' | 'grid' | 'dot' | 'stripe'

export const BACKGROUNDS: { key: BgKey; bg: string; text: string; patternStyle?: CSSProperties }[] = [
  { key: 'black',  bg: '#1D1D1F', text: '#FFFFFF' },
  { key: 'ash',    bg: '#8E8E93', text: '#FFFFFF' },
  { key: 'white',  bg: '#FFFFFF', text: '#1D1D1F' },
  {
    key: 'grid', bg: '#F5F5F7', text: '#1D1D1F',
    patternStyle: {
      backgroundImage: 'linear-gradient(rgba(0,0,0,0.08) 1px,transparent 1px),linear-gradient(90deg,rgba(0,0,0,0.08) 1px,transparent 1px)',
      backgroundSize: '12px 12px',
    },
  },
  {
    key: 'dot', bg: '#F0F0F0', text: '#1D1D1F',
    patternStyle: {
      backgroundImage: 'radial-gradient(circle, rgba(0,0,0,0.2) 1px, transparent 1px)',
      backgroundSize: '8px 8px',
    },
  },
  {
    key: 'stripe', bg: '#FAFAFA', text: '#1D1D1F',
    patternStyle: {
      backgroundImage: 'repeating-linear-gradient(45deg, rgba(0,0,0,0.05) 0px, rgba(0,0,0,0.05) 1px, transparent 1px, transparent 8px)',
    },
  },
]
