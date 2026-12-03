// src/lib/motion-templates/variant-3.ts
import type { MotionTemplateSpec } from './types'

export const VARIANT_3: MotionTemplateSpec = {
  id: 'variant-3',
  name: 'Variant 3 (placeholder)',
  status: 'placeholder',
  palette: {
    // TODO(Phase 5): real palette values from user
    background: '#fef3c7',
    panelBackground: '#451a03',
    accent: '#b45309',
  },
  backgroundTreatment: 'solid',
  panel: {
    // TODO(Phase 5): real panel position from user
    x: 110,
    y: 620,
    width: 860,
    height: 980,
    radius: 32,
    position: 'center',
  },
  typography: {
    headline: { font: 'barlow', sizePx: 96, color: '#0a0a0a', weight: 900 },
    body: { font: 'inter', sizePx: 34, color: '#451a03', weight: 400 },
    panelBody: { font: 'inter', sizePx: 34, color: '#fef3c7', weight: 400 },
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
