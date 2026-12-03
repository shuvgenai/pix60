/**
 * Slide Design Agent — renders editorial typographic slides via Puppeteer HTML-to-PNG.
 * All brand tokens read from profile.json (including brandStyle type system).
 * Deck-level overrides read from deck-overrides.json (null = inherit from brandStyle).
 * Produces 1080×1350 PNG carousels.
 */

import { Job, Slide, BrandStyleSchema, DeckOverrides } from '../schemas'
import { writeJob, readProfile, readDeckOverrides } from '../state'
import { writeJobFile, readJobFile, getJobDir } from '../workspace'
import { renderMotionDeckFromScenes } from '../motion-deck-render'
import { closeMotionBrowser } from '../motion-renderer.ts'
import { MOTION_TEMPLATES, DEFAULT_MOTION_TEMPLATE } from '../motion-templates'
import path from 'path'
import { renderSlide, closeBrowser, SlideInput, BrandContext, loadLogoFromPath, FONT_REGISTRY, THEMES, DEFAULT_THEME } from '../slide-renderer'
import { runTemplateArchitect } from './template-architect'

function applyDeckOverrides(brandStyle: ReturnType<typeof BrandStyleSchema.parse>, overrides: DeckOverrides) {
  const roles = ['title', 'subheading', 'body', 'footer'] as const
  const merged = { ...brandStyle, textStyles: { ...brandStyle.textStyles } }
  for (const role of roles) {
    const ov = overrides[role]
    if (!ov) continue
    merged.textStyles = {
      ...merged.textStyles,
      [role]: {
        ...merged.textStyles[role],
        ...(ov.font     != null ? { font:    ov.font    } : {}),
        ...(ov.size     != null ? { size:    ov.size    } : {}),
        ...(ov.colorId  != null ? { colorId: ov.colorId } : {}),
      },
    }
  }
  return merged
}

// Same resolution Carousel/Reel and Motion Deck both use to turn a tenant's
// profile.json into a single accent hex: brandStyle.palette's primary color,
// else the legacy top-level accentColor, else the hardcoded fallback.
function resolveAccentColor(profile: ReturnType<typeof readProfile>): string {
  const brandStyle = BrandStyleSchema.parse(profile.brandStyle ?? {})
  const primaryPalette = brandStyle.palette.find(p => p.isPrimary)
  return primaryPalette?.hex || profile.accentColor || '#B5421A'
}

function buildBrandContext(profile: ReturnType<typeof readProfile>, deckOverrides: DeckOverrides): BrandContext {
  const handle = (profile.instagramHandle || 'yourbrand').replace(/^@/, '')
  const logoBase64 = profile.brandLogoPath ? loadLogoFromPath(profile.brandLogoPath) : null

  const brandStyle = BrandStyleSchema.parse(profile.brandStyle ?? {})
  const accentColor = resolveAccentColor(profile)

  const bodyFontKey = brandStyle.textStyles.body.font || profile.defaultFont || 'barlow'
  const bodyFontEntry = FONT_REGISTRY[bodyFontKey] ?? FONT_REGISTRY['barlow']

  const mergedStyle = applyDeckOverrides(brandStyle, deckOverrides)

  return {
    handle,
    brandName: profile.brandName || '',
    logoBase64,
    accentColor,
    bodyFont: bodyFontEntry.css,
    bodyFontUrl: bodyFontEntry.url,
    brandStyle: mergedStyle,
  }
}

export async function runSlideDesign(job: Job): Promise<Partial<Job>> {
  console.log('[SlideDesign] Starting slide design agent')

  if (job.format === 'motion_deck') {
    if (!job.motionScenes || job.motionScenes.length === 0) {
      throw new Error('[SlideDesign] motion_deck job has no motionScenes — Motion Script (stage 5) must run first')
    }
    const rawSpec = (job.motionTemplateId && MOTION_TEMPLATES[job.motionTemplateId]) || DEFAULT_MOTION_TEMPLATE
    // Structural colors (background/panelBackground) stay whatever the theme defines —
    // only accent is ever tenant-driven, and only for templates that opt in.
    const spec = rawSpec.palette.accentSource === 'tenant'
      ? { ...rawSpec, palette: { ...rawSpec.palette, accent: resolveAccentColor(readProfile(job.userId)) } }
      : rawSpec
    const motionBrand = buildBrandContext(readProfile(job.userId), readDeckOverrides(job.id))
    console.log(`[SlideDesign] motion_deck: rendering ${job.motionScenes.length} scene(s) via template "${spec.id}" accent:${spec.palette.accent} handle:@${motionBrand.handle}`)
    const outputDir = path.join(getJobDir(job.id), 'motion')
    let finalVideoPath: string
    let updatedJob: Partial<Job>
    try {
      finalVideoPath = await renderMotionDeckFromScenes(spec, job.motionScenes, outputDir, motionBrand)
      console.log(`[SlideDesign] motion_deck rendered: ${finalVideoPath}`)
      // What is in the video, for the publish safety check (later scene edits do not re-render it).
      writeJobFile(job.id, 'motion/manifest.json', JSON.stringify(job.motionScenes, null, 2))
      updatedJob = { finalVideoPath }
      writeJob({ ...job, ...updatedJob })
    } finally {
      await closeMotionBrowser()
    }
    return updatedJob
  }

  const selectedScript = job.scripts?.find(s => s.id === job.selectedScriptId)
  if (!selectedScript) throw new Error('[SlideDesign] No selected script')

  const profile = readProfile(job.userId)
  const deckOverrides = readDeckOverrides(job.id)
  const brand = buildBrandContext(profile, deckOverrides)

  console.log(`[SlideDesign] Brand: ${brand.brandName} @${brand.handle} accent:${brand.accentColor}`)
  console.log(`[SlideDesign] Title font: ${brand.brandStyle.textStyles.title.font} ${brand.brandStyle.textStyles.title.size}px`)

  const scriptSlides = selectedScript.slides
  const total = scriptSlides.length
  const slides: Slide[] = []

  // Derive topic category from content.json keywords (first keyword, title-cased)
  let topicCategory: string | undefined
  try {
    const contentRaw = readJobFile(job.id, 'content.json')
    if (contentRaw) {
      const content = JSON.parse(contentRaw)
      const kw: string = content?.keywords?.[0] ?? ''
      topicCategory = kw.toUpperCase() || undefined
    }
  } catch { /* no content.json yet — skip */ }

  const allSlides: SlideInput[] = scriptSlides.map(s => ({
    id: s.id,
    type: s.type as 'hook' | 'content' | 'cta',
    title: s.title,
    copy: s.copy,
    ...(s.type === 'hook' && topicCategory ? { eyebrow: topicCategory } : {}),
  }))

  // Build a position (1-based) → spec slide lookup when templateSpec is present.
  // When absent, specByPosition is empty and every slide renders via the existing type-based path.
  const specByPosition: Record<number, { layout: string }> = {}
  if (job.templateSpec) {
    for (const s of job.templateSpec.slides) {
      specByPosition[s.position] = { layout: s.layout }
    }
    console.log(`[SlideDesign] templateSpec present: deck_pattern=${job.templateSpec.deck_pattern}`)
  }

  // deckPattern dispatch — only activates when templateSpec is absent and deckPattern is set.
  // For 'mixed': run Template Architect inline to populate specByPosition per-slide.
  // For all other patterns: uniform layout is applied per-slide in the render loop below.
  if (!job.templateSpec && job.deckPattern) {
    if (job.deckPattern === 'mixed') {
      try {
        const spec = await runTemplateArchitect(job)
        for (const s of spec.slides) {
          specByPosition[s.position] = { layout: s.layout }
        }
        console.log(`[SlideDesign] deckPattern=mixed → Template Architect: deck_pattern=${spec.deck_pattern}`)
      } catch (err) {
        console.warn(`[SlideDesign] deckPattern=mixed → Template Architect failed, using default layout: ${err}`)
      }
    } else {
      console.log(`[SlideDesign] deckPattern=${job.deckPattern}`)
    }
  }

  // Resolve theme — absent/null themeId → DEFAULT_THEME (all existing decks unaffected).
  const theme = THEMES[job.themeId ?? 'default'] ?? DEFAULT_THEME
  console.log(`[SlideDesign] theme: ${job.themeId ?? 'default'}`)

  // Tracks which userImageUrl to consume next for annotated-screenshot slides.
  let imageUrlIndex = 0

  try {
    for (let i = 0; i < scriptSlides.length; i++) {
      const scriptSlide = scriptSlides[i]
      const slideNum = i + 1
      const specSlide = specByPosition[slideNum]

      // Resolve layout + optional imageUrl for this slide.
      // Only 'annotated-screenshot' is handled; every other layout (including absent)
      // falls back to the existing type-based render — byte-identical to pre-Phase-2.
      let layout: string | undefined
      let imageUrl: string | undefined
      if (specSlide?.layout === 'annotated-screenshot') {
        layout = 'annotated-screenshot'
        imageUrl = job.userImageUrls?.[imageUrlIndex] ?? undefined
        imageUrlIndex++
        if (imageUrl) {
          console.log(`[SlideDesign] Slide ${slideNum}: annotated-screenshot imageUrl=${imageUrl.slice(0, 60)}…`)
        } else {
          console.log(`[SlideDesign] Slide ${slideNum}: annotated-screenshot requested but no userImageUrl — falling back to content`)
        }
      } else if (specSlide?.layout === 'number-led') {
        layout = 'number-led'
      } else if (specSlide?.layout === 'stat-block') {
        layout = 'stat-block'
      } else if (specSlide?.layout === 'comparison-columns') {
        layout = 'comparison-columns'
      } else if (specSlide?.layout === 'full-bleed-text') {
        layout = 'full-bleed-text'
      } else if (specSlide?.layout === 'quote-card') {
        layout = 'quote-card'
      } else if (specSlide?.layout === 'checklist') {
        layout = 'checklist'
      }

      // deckPattern fallback: applies when no templateSpec/specSlide set a layout and
      // deckPattern is a uniform pattern (not 'mixed' — that already populated specByPosition above).
      if (!layout && job.deckPattern && job.deckPattern !== 'mixed' && scriptSlide.type === 'content') {
        switch (job.deckPattern) {
          case 'stat-led':
            layout = 'stat-block'
            break
          case 'number-led':
            layout = 'number-led'
            break
          case 'vs-comparison':
            layout = 'comparison-columns'
            break
          case 'showcase': {
            const imgUrl = job.userImageUrls?.[imageUrlIndex]
            if (imgUrl) {
              layout = 'annotated-screenshot'
              imageUrl = imgUrl
              imageUrlIndex++
              console.log(`[SlideDesign] Slide ${slideNum}: showcase imageUrl=${imgUrl.slice(0, 60)}…`)
            } else {
              console.log(`[SlideDesign] Slide ${slideNum}: showcase — no image available, using default`)
            }
            break
          }
          // 'listicle': no layout override — falls through to default content renderer
        }
      }

      // Fallback: if userImageUrls present but no deckPattern set, embed images automatically
      // on content slides — same behaviour as 'showcase' without requiring explicit selection.
      if (!layout && !job.deckPattern && scriptSlide.type === 'content') {
        const imgUrl = job.userImageUrls?.[imageUrlIndex] ?? undefined
        if (imgUrl) {
          layout = 'annotated-screenshot'
          imageUrl = imgUrl
          imageUrlIndex++
          console.log(`[SlideDesign] Slide ${slideNum}: auto-embed image from userImageUrls[${imageUrlIndex - 1}]`)
        }
      }

      console.log(`[SlideDesign] Rendering slide ${slideNum}/${total}: ${scriptSlide.type}${layout ? ` [${layout}]` : ''}`)

      const pngBuffer = await renderSlide(
        {
          id: scriptSlide.id,
          type: scriptSlide.type as 'hook' | 'content' | 'cta',
          title: scriptSlide.title,
          copy: scriptSlide.copy,
          layout,
          imageUrl,
          ...(scriptSlide.type === 'hook' && topicCategory ? { eyebrow: topicCategory } : {}),
        },
        slideNum,
        total,
        brand,
        allSlides,
        // variant 0 = original seed (job.id only) → backward-compatible with all existing decks.
        // variant 1+ appends ':N' to advance to the next palette.
        (job.paletteVariant ?? 0) === 0 ? job.id : job.id + ':' + job.paletteVariant,
        theme,
      )

      const filename = `slides/slide_${slideNum.toString().padStart(2, '0')}.png`
      writeJobFile(job.id, filename, pngBuffer)
      console.log(`[SlideDesign] Saved ${filename} (${Math.round(pngBuffer.length / 1024)}KB)`)

      slides.push({
        ...scriptSlide,
        assetPath: null,
        imagePath: filename,
      })
    }
  } finally {
    await closeBrowser()
  }

  writeJobFile(job.id, 'slides/manifest.json', JSON.stringify(slides, null, 2))
  console.log(`[SlideDesign] Rendered ${slides.length} slides`)

  const updatedJob: Partial<Job> = { slides }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
