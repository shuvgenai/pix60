// src/lib/motion-templates/theme-nightgrid.ts
// Candidate theme for the 3-way Motion Deck picker (fixture-only, not yet approved).
// "Night Grid": dark charcoal-navy background, light cream panel (inverse of theme_brutalist), geometric/techy.
import type { MotionTemplateSpec } from './types'

export const THEME_NIGHTGRID: MotionTemplateSpec = {
  id: 'theme_nightgrid',
  name: 'Night Grid',
  status: 'approved',
  palette: {
    background: '#0e1116',        // fixed structural — deep charcoal-navy, never tenant-driven
    panelBackground: '#f4f1ea',   // fixed structural — warm off-white panel, never tenant-driven
    accent: '#22d3ee',            // fallback only — real renders use the tenant's resolved accent
    accentSource: 'tenant',
  },
  backgroundTreatment: 'grid',
  panel: {
    x: 110,
    y: 620,
    width: 860,
    height: 980,
    radius: 12,
    position: 'center',
  },
  panelBorder: '1.5px solid rgba(0,0,0,0.08)',
  coverAccentSvg: `<svg width="140" height="140" viewBox="0 0 140 140" fill="none">
    <rect x="30" y="30" width="80" height="80" stroke="currentColor" stroke-width="5" transform="rotate(45 70 70)"/>
    <circle cx="70" cy="70" r="6" fill="currentColor"/>
  </svg>`,
  typography: {
    headline: { font: 'space-grotesk', sizePx: 96, color: '#f4f1ea', weight: 700 },
    body: { font: 'ibm-plex-mono', sizePx: 30, color: '#a8b0ba', weight: 400 },
    panelBody: { font: 'ibm-plex-mono', sizePx: 30, color: '#0e1116', weight: 400 },
    footer: { font: 'ibm-plex-mono', sizePx: 24, color: '#6b7280', weight: 400 },
  },
  sceneSequence: ['cover', 'static', 'prompt-card', 'screenshot-embed', 'scroll', 'cta'],
  composition: {
    static: { holdSec: 3, zoompan: false },
    scroll: { pxPerSec: 90 },
    clip: { panelPaddingPx: 24 },
    cta: { holdSec: 4 },
  },
}
