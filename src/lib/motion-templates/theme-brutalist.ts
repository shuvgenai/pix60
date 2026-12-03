// src/lib/motion-templates/theme-brutalist.ts
import type { MotionTemplateSpec } from './types'

export const THEME_BRUTALIST: MotionTemplateSpec = {
  id: 'theme_brutalist',
  name: 'Brutalist Grid',
  status: 'approved',
  palette: {
    background: '#fafaf8',        // fixed structural — brutalist identity, never tenant-driven
    panelBackground: '#0a0a0a',   // fixed structural — brutalist identity, never tenant-driven
    accent: '#B5421A',            // fallback only — real renders use the tenant's resolved accent (accentSource below)
    accentSource: 'tenant',
  },
  backgroundTreatment: 'dots',
  panel: {
    x: 140,
    y: 620,
    width: 860,
    height: 980,
    radius: 20,
    position: 'right',
  },
  panelBorder: '1.5px solid rgba(255,255,255,0.12)',
  coverAccentSvg: `<svg width="220" height="220" viewBox="0 0 160 160" fill="none">
    <path d="M80 10 L92 68 L150 80 L92 92 L80 150 L68 92 L10 80 L68 68 Z" stroke="currentColor" stroke-width="6" fill="none" stroke-linejoin="round"/>
  </svg>`,
  typography: {
    headline: { font: 'archivo', sizePx: 96, color: '#0a0a0a', weight: 900 },
    body: { font: 'archivo', sizePx: 34, color: '#0a0a0a', weight: 400 },
    panelBody: { font: 'archivo', sizePx: 34, color: '#fafaf8', weight: 400 },
    footer: { font: 'archivo', sizePx: 28, color: '#71717a', weight: 400 },
  },
  sceneSequence: ['cover', 'static', 'prompt-card', 'screenshot-embed', 'scroll', 'cta'],
  composition: {
    static: { holdSec: 3, zoompan: false },
    scroll: { pxPerSec: 90 },
    clip: { panelPaddingPx: 24 },
    cta: { holdSec: 4 },
  },
}
