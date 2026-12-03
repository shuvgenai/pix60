// src/lib/motion-deck-render.ts
// Phase 3 Step 2 — thin orchestration: turns job.motionScenes into one
// finished, narrated, assembled deck MP4. Pure composition of already-tested
// modules (motion-voiceover.ts scene renderers + motion-assembler.ts concat).
// Zero changes to motion-renderer.ts / motion-voiceover.ts / motion-assembler.ts.
import {
  renderStaticSceneWithNarration,
  renderScrollSceneWithNarration,
  renderCtaSceneWithNarration,
  renderCoverSceneWithNarration,
  renderPromptCardSceneWithNarration,
  renderScreenshotEmbedSceneWithNarration,
} from './motion-voiceover.ts'
import { assembleMotionDeck } from './motion-assembler.ts'
import type { MotionTemplateSpec } from './motion-templates/types'
import type { MotionSceneRenderContext } from './motion-renderer.ts'
import type { MotionScene } from './schemas'
import type { BrandContext } from './slide-renderer'

// Role label shown in the reference design's topbar ("N° 0X / 0N · ROLE").
// First scene in the deck reads HOOK regardless of type (cover or static can
// both open a deck); the closing CTA scene always reads WRAP; everything in
// between reads FEATURE. Matches slide-renderer.ts's hookHTML/contentHTML/
// ctaHTML role convention.
function roleFor(sceneType: MotionScene['type'], index: number): string {
  if (sceneType === 'cta') return 'WRAP'
  if (index === 1) return 'HOOK'
  return 'FEATURE'
}

export async function renderMotionDeckFromScenes(
  spec: MotionTemplateSpec,
  motionScenes: MotionScene[],
  outputDir: string,
  brand?: BrandContext,
): Promise<string> {
  const sceneFinalPaths: string[] = []
  const total = motionScenes.length

  for (let i = 0; i < motionScenes.length; i++) {
    const scene = motionScenes[i]
    const index = i + 1
    const context: MotionSceneRenderContext | undefined = brand
      ? { brand: { handle: brand.handle, brandName: brand.brandName }, index, total, role: roleFor(scene.type, index) }
      : undefined
    if (scene.type === 'static') {
      const result = await renderStaticSceneWithNarration(
        spec,
        { headline: scene.content.headline, body: scene.content.body },
        scene.narration,
        outputDir,
        context,
      )
      sceneFinalPaths.push(result.finalPath)
    } else if (scene.type === 'scroll') {
      const result = await renderScrollSceneWithNarration(
        spec,
        { headline: scene.content.headline, longformText: scene.content.longformText },
        scene.narration,
        outputDir,
        context,
      )
      sceneFinalPaths.push(result.finalPath)
    } else if (scene.type === 'cta') {
      const result = await renderCtaSceneWithNarration(
        spec,
        { commentTriggerKeyword: scene.content.commentTriggerKeyword, offerLine: scene.content.offerLine },
        scene.narration,
        outputDir,
        context,
      )
      sceneFinalPaths.push(result.finalPath)
    } else if (scene.type === 'cover') {
      const result = await renderCoverSceneWithNarration(
        spec,
        { headline: scene.content.headline },
        scene.narration,
        outputDir,
        context,
      )
      sceneFinalPaths.push(result.finalPath)
    } else if (scene.type === 'prompt-card') {
      const result = await renderPromptCardSceneWithNarration(
        spec,
        { commandTag: scene.content.commandTag, promptText: scene.content.promptText },
        scene.narration,
        outputDir,
        context,
      )
      sceneFinalPaths.push(result.finalPath)
    } else if (scene.type === 'screenshot-embed') {
      const result = await renderScreenshotEmbedSceneWithNarration(
        spec,
        {
          headline: scene.content.headline,
          imagePath: scene.content.imagePath,
          commandTag: scene.content.commandTag,
          caption: scene.content.caption,
        },
        scene.narration,
        outputDir,
        context,
      )
      sceneFinalPaths.push(result.finalPath)
    } else {
      throw new Error(`[MotionDeckRender] Unknown scene type: ${(scene as { type: string }).type}`)
    }
  }

  return assembleMotionDeck(sceneFinalPaths, outputDir)
}
