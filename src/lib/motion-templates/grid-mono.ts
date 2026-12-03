// src/lib/motion-templates/grid-mono.ts
import type { MotionTemplateSpec } from './types'

export const GRID_MONO: MotionTemplateSpec = {
  id: 'grid-mono',
  name: 'Grid Mono',
  status: 'approved',
  palette: {
    background: '#f5f5f4',
    panelBackground: '#111111',
    accent: '#111111',
    accentSource: 'tenant',
  },
  backgroundTreatment: 'grid',
  panel: {
    x: 140,
    y: 620,
    width: 860,
    height: 980,
    radius: 32,
    position: 'right',
  },
  typography: {
    headline: { font: 'barlow', sizePx: 96, color: '#0a0a0a', weight: 900 },
    body: { font: 'inter', sizePx: 34, color: '#111111', weight: 400 },
    panelBody: { font: 'inter', sizePx: 34, color: '#f5f5f4', weight: 400 },
    footer: { font: 'inter', sizePx: 28, color: '#71717a', weight: 400 },
  },
  sceneSequence: ['cover', 'static', 'scroll', 'clip', 'static', 'cta'],
  composition: {
    static: { holdSec: 3, zoompan: false },
    scroll: { pxPerSec: 90 },
    clip: { panelPaddingPx: 24 },
    cta: { holdSec: 4 },
  },
}
