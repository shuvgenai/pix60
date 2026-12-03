/**
 * Binder Agent — maps each slide's copy to its matching asset, producing binding.json.
 * Pure computation — no external API calls needed.
 */

import { Job, BindingSlide, Slide } from '../schemas'
import { writeJob } from '../state'
import { writeJobFile } from '../workspace'

function generateImagePrompt(slide: Slide, topic: string): string {
  const baseStyle = 'monochrome, black and white, high contrast, minimalist, editorial photography style, white background'

  switch (slide.type) {
    case 'hook':
      return `Abstract conceptual image representing ${topic}. Bold, dramatic composition. ${baseStyle}.`
    case 'cta':
      return `Minimalist call-to-action visual. Clean geometric shapes, forward motion implied. ${baseStyle}.`
    case 'content':
      // Extract key concept from title
      const concept = slide.title.replace(/^\d+\.\s+/, '').toLowerCase()
      return `Conceptual illustration of ${concept} in the context of ${topic}. Clean, professional. ${baseStyle}.`
  }
}

export async function runBinder(job: Job): Promise<Partial<Job>> {
  console.log('[Binder] Starting binder agent')

  if (job.format === 'motion_deck') {
    // motion_deck jobs carry all rendering data on the Script itself (motionScenes),
    // so no asset binding is needed.
    return {}
  }

  const selectedScript = job.scripts?.find(s => s.id === job.selectedScriptId)
  if (!selectedScript) {
    throw new Error('[Binder] No selected script found')
  }

  const topic = job.topics?.find(t => t.id === job.selectedTopicId)?.title ?? 'AI content'

  const binding: BindingSlide[] = selectedScript.slides.map(slide => {
    // Check if there's a matching asset image
    const assetPath = `assets/images/slide_${slide.id.toString().padStart(2, '0')}_placeholder.txt`

    return {
      slideId: slide.id,
      copy: slide.copy,
      assetPath,
      assetType: slide.type === 'cta' ? 'logo' : 'image',
      imagePrompt: generateImagePrompt(slide, topic),
    }
  })

  // Save binding.json to job folder
  writeJobFile(job.id, 'binding.json', JSON.stringify(binding, null, 2))

  // Also save the selected script.json
  writeJobFile(job.id, 'script.json', JSON.stringify(selectedScript, null, 2))

  console.log(`[Binder] Bound ${binding.length} slides`)

  const updatedJob: Partial<Job> = { binding }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
