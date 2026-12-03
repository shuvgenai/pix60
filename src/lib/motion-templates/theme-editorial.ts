// src/lib/motion-templates/theme-editorial.ts
// Candidate theme for the 3-way Motion Deck picker (fixture-only, not yet approved).
// "Editorial Warm": warm paper background, serif headline, dark espresso panel on the left.
import type { MotionTemplateSpec } from './types'

export const THEME_EDITORIAL: MotionTemplateSpec = {
  id: 'theme_editorial',
  name: 'Editorial Warm',
  status: 'approved',
  palette: {
    background: '#faf6ef',        // fixed structural — warm paper, never tenant-driven
    panelBackground: '#2b2420',   // fixed structural — deep warm espresso, never tenant-driven
    accent: '#c2410c',            // fallback only — real renders use the tenant's resolved accent
    accentSource: 'tenant',
  },
  backgroundTreatment: 'solid',
  panel: {
    x: 96,
    y: 620,
    width: 880,
    height: 980,
    radius: 28,
    position: 'left',
  },
  panelBorder: '1.5px solid rgba(255,255,255,0.10)',
  coverAccentSvg: `<svg width="180" height="60" viewBox="0 0 180 60" fill="none">
    <line x1="0" y1="30" x2="70" y2="30" stroke="currentColor" stroke-width="3"/>
    <circle cx="90" cy="30" r="8" fill="currentColor"/>
    <line x1="110" y1="30" x2="180" y2="30" stroke="currentColor" stroke-width="3"/>
  </svg>`,
  typography: {
    headline: { font: 'playfair', sizePx: 92, color: '#1c1712', weight: 700 },
    body: { font: 'inter', sizePx: 34, color: '#44403c', weight: 400 },
    panelBody: { font: 'inter', sizePx: 34, color: '#faf6ef', weight: 400 },
    footer: { font: 'inter', sizePx: 26, color: '#78716c', weight: 400 },
  },
  sceneSequence: ['cover', 'static', 'prompt-card', 'screenshot-embed', 'scroll', 'cta'],
  composition: {
    static: { holdSec: 3, zoompan: false },
    scroll: { pxPerSec: 90 },
    clip: { panelPaddingPx: 24 },
    cta: { holdSec: 4 },
  },
}
