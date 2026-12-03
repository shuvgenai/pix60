// Pure, dependency-free (tested with `node --test`). Do not add imports here.

const HEX = /^#[0-9a-fA-F]{6}$/

export interface CoverPromptInput {
  title: string
  keyword: string
  brandTone: string
  accentColor: string
}

/** Prompt for a blog title image: editorial illustration, brand accent, never any text or logos. */
export function buildCoverPrompt(input: CoverPromptInput): string {
  const title = input.title.trim().slice(0, 200)
  const keyword = input.keyword.trim().slice(0, 80)
  const tone = input.brandTone.trim().slice(0, 120)
  const accent = HEX.test(input.accentColor) ? `Use ${input.accentColor} as the single accent colour.` : ''

  return [
    `Editorial hero image for a blog article titled "${title}"${keyword ? ` (topic: ${keyword})` : ''}.`,
    'A clear, striking conceptual illustration that visually explains the idea, wide landscape composition, strong focal point, clean modern style, high contrast, plenty of breathing room.',
    tone ? `Mood: ${tone}.` : '',
    accent,
    'IMPORTANT: no text, no letters, no numbers, no logos, no watermarks, no UI screenshots.',
  ].filter(Boolean).join(' ')
}
