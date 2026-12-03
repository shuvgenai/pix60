// src/lib/motion-templates/types.ts

export type MotionSceneType = 'static' | 'scroll' | 'clip' | 'cta' | 'cover' | 'prompt-card' | 'screenshot-embed'

export interface MotionPanelGeometry {
  x: number
  y: number
  width: number
  height: number          // px, within a 1080x1920 canvas
  radius: number
  position: 'left' | 'right' | 'center'
}

export interface MotionTypographyRole {
  font: 'barlow' | 'inter' | 'space-grotesk' | 'dm-sans' | 'archivo' | 'ibm-plex-mono' | 'playfair'
  sizePx: number
  color: string
  weight?: number
}

export interface MotionTemplateSpec {
  id: string
  name: string
  status: 'approved' | 'placeholder'  // only 'approved' templates are user-selectable (dashboard picker)
  palette: {
    background: string        // fixed structural color — defines the theme's identity, never tenant-driven
    panelBackground: string   // fixed structural color — defines the theme's identity, never tenant-driven
    accent: string             // fallback hex only. Real renders override this with the tenant's resolved
                               // accent (see accentSource) — same resolution slide-design.ts's
                               // buildBrandContext() already uses for Carousel/Reel: brandStyle.palette's
                               // isPrimary color, else profile.accentColor, else '#B5421A'.
    accentSource?: 'tenant' | 'fixed'  // 'tenant' = accent gets overridden from profile.json at render
                                        // time (see resolveAccentColor() in slide-design.ts). Omitted/'fixed'
                                        // = accent stays exactly the hex above (existing behavior, unchanged
                                        // for grid-mono/variant-2/variant-3). Structural colors (background,
                                        // panelBackground) are NEVER tenant-driven regardless of this flag.
  }
  backgroundTreatment: 'grid' | 'solid' | 'gradient' | 'dots'
  panel: MotionPanelGeometry
  panelBorder?: string        // CSS border shorthand for card-like panels (scroll/prompt-card/screenshot-embed).
                               // Omitted = 'none' (existing templates unaffected). Reuse the translucent-white
                               // hairline pattern from slide-renderer.ts's dark-surface cards, e.g.
                               // '1.5px solid rgba(255,255,255,0.12)'.
  coverAccentSvg?: string     // raw SVG markup for the 'cover' scene's decorative accent, using currentColor
                               // for fill/stroke (the wrapping element sets CSS color to the resolved accent —
                               // same currentColor convention as slide-renderer.ts's SVG_ACCENTS). Omitted =
                               // falls back to the plain accent-colored rule.
  typography: {
    headline: MotionTypographyRole
    body: MotionTypographyRole
    panelBody: MotionTypographyRole
    footer: MotionTypographyRole
  }
  sceneSequence: MotionSceneType[]
  composition: {
    static: { holdSec: number; zoompan: boolean }
    scroll: { pxPerSec: number }
    clip: { panelPaddingPx: number }
    cta: { holdSec: number }
  }
}
