// src/lib/motion-templates/variant-2.ts
import type { MotionTemplateSpec } from './types'

export const VARIANT_2: MotionTemplateSpec = {
  id: 'variant-2',
  name: 'Variant 2 (placeholder)',
  status: 'placeholder',
  palette: {
    // TODO(Phase 5): real palette values from user
    background: '#eef2ff',
    panelBackground: '#1e1b4b',
    accent: '#4338ca',
  },
  backgroundTreatment: 'grid',
  panel: {
    // TODO(Phase 5): real panel position from user
    x: 80,
    y: 620,
    width: 860,
    height: 980,
    radius: 32,
    position: 'left',
  },
  typography: {
    headline: { font: 'barlow', sizePx: 96, color: '#0a0a0a', weight: 900 },
    body: { font: 'inter', sizePx: 34, color: '#1e1b4b', weight: 400 },
    panelBody: { font: 'inter', sizePx: 34, color: '#eef2ff', weight: 400 },
    footer: { font: 'inter', sizePx: 28, color: '#71717a', weight: 400 },
  },
  sceneSequence: ['static', 'scroll', 'clip', 'static', 'cta'],
  composition: {
    static: { holdSec: 3, zoompan: false },
    scroll: { pxPerSec: 90 },
    clip: { panelPaddingPx: 24 },
    cta: { holdSec: 4 },
  },
}
