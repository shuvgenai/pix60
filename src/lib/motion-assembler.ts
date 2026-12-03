// src/lib/motion-assembler.ts
// Phase 3 Step 1 — concatenates muxed (audio+video) scene MP4s from Phase 2
// into one continuous vertical deck MP4. Sibling to motion-renderer.ts /
// motion-voiceover.ts; does not modify either.
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { runFfmpeg } from './motion-renderer.ts'

// Uses filter_complex concat (re-encode) rather than the concat demuxer
// stream-copy shortcut — guarantees a valid single continuous output even if
// individual scenes' encode parameters drift slightly (different libx264
// versions/GOP structure between a `-loop 1` static encode and a screencast-
// derived scroll encode), at the cost of one re-encode pass.
export async function assembleMotionDeck(
  sceneMp4Paths: string[],
  outputDir: string,
): Promise<string> {
  if (sceneMp4Paths.length === 0) {
    throw new Error('[MotionAssembler] No scene paths provided')
  }

  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const outPath = path.join(outputDir, `motion-deck-${suffix}.mp4`)

  const inputArgs = sceneMp4Paths.flatMap((p) => ['-i', p])
  const filterInputs = sceneMp4Paths.map((_, i) => `[${i}:v][${i}:a]`).join('')
  const filterComplex = `${filterInputs}concat=n=${sceneMp4Paths.length}:v=1:a=1[outv][outa]`

  await runFfmpeg([
    ...inputArgs,
    '-filter_complex', filterComplex,
    '-map', '[outv]', '-map', '[outa]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '192k',
    outPath,
  ])

  return outPath
}
