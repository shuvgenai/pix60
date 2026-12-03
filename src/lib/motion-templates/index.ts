// src/lib/motion-templates/index.ts
import { GRID_MONO } from './grid-mono.ts'
import { VARIANT_2 } from './variant-2.ts'
import { VARIANT_3 } from './variant-3.ts'
import { THEME_BRUTALIST } from './theme-brutalist.ts'
import { THEME_EDITORIAL } from './theme-editorial.ts'
import { THEME_NIGHTGRID } from './theme-nightgrid.ts'
import type { MotionTemplateSpec } from './types'

export { GRID_MONO, VARIANT_2, VARIANT_3, THEME_BRUTALIST, THEME_EDITORIAL, THEME_NIGHTGRID }
export type { MotionTemplateSpec } from './types'

export const MOTION_TEMPLATES: Record<string, MotionTemplateSpec> = {
  'grid-mono': GRID_MONO,
  'variant-2': VARIANT_2,
  'variant-3': VARIANT_3,
  'theme_brutalist': THEME_BRUTALIST,
  'theme_editorial': THEME_EDITORIAL,
  'theme_nightgrid': THEME_NIGHTGRID,
}

// grid-mono stays here as the fallback for jobs with no motionTemplateId set,
// but is hidden from the Gate-1 picker (dashboard/page.tsx excludes it by id) —
// the user rejected its look. theme_brutalist is the most mature of the three
// approved picker options (fully designed and verified before theme_editorial/
// theme_nightgrid existed), so it's the safer default for any pre-pick state.
export const DEFAULT_MOTION_TEMPLATE = THEME_BRUTALIST
