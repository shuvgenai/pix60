/**
 * Pixel-level comparison of before vs after golden snapshots using sharp.
 * Reports per-slide: matching pixels / total pixels, max channel diff, mean diff.
 */
import { fileURLToPath, pathToFileURL } from 'url'
import { dirname, join } from 'path'
import fs from 'fs'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = dirname(__filename)
const ROOT       = join(__dirname, '..')

const sharpPath = join(ROOT, 'node_modules/.pnpm/sharp@0.34.5/node_modules/sharp/lib/index.js')
const { default: sharp } = await import(pathToFileURL(sharpPath).href)

const SLIDES = ['01', '02', '03', '04']
const PREFIX_A = process.argv[2] ?? 'before'
const PREFIX_B = process.argv[3] ?? 'after'

let allIdentical = true

for (const idx of SLIDES) {
  const pathA = join(ROOT, 'golden', `${PREFIX_A}_${idx}.png`)
  const pathB = join(ROOT, 'golden', `${PREFIX_B}_${idx}.png`)

  if (!fs.existsSync(pathA) || !fs.existsSync(pathB)) {
    console.log(`Slide ${idx}: MISSING file(s)`)
    allIdentical = false
    continue
  }

  const [rawA, rawB] = await Promise.all([
    sharp(pathA).raw().toBuffer({ resolveWithObject: true }),
    sharp(pathB).raw().toBuffer({ resolveWithObject: true }),
  ])

  if (rawA.info.width !== rawB.info.width || rawA.info.height !== rawB.info.height) {
    console.log(`Slide ${idx}: DIMENSION MISMATCH ${rawA.info.width}x${rawA.info.height} vs ${rawB.info.width}x${rawB.info.height}`)
    allIdentical = false
    continue
  }

  const totalChannels = rawA.data.length
  let diffPixels = 0
  let maxDiff = 0
  let sumDiff = 0
  const CHANNELS = rawA.info.channels

  for (let i = 0; i < totalChannels; i += CHANNELS) {
    let pixelDiff = 0
    for (let c = 0; c < CHANNELS; c++) {
      const d = Math.abs(rawA.data[i + c] - rawB.data[i + c])
      if (d > pixelDiff) pixelDiff = d
      if (d > maxDiff) maxDiff = d
      sumDiff += d
    }
    if (pixelDiff > 0) diffPixels++
  }

  const totalPixels = rawA.info.width * rawA.info.height
  const meanDiff = (sumDiff / totalChannels).toFixed(4)
  const status = diffPixels === 0 ? 'IDENTICAL' : `DIFFERS (${diffPixels}/${totalPixels} pixels, maxDiff=${maxDiff}, meanDiff=${meanDiff})`
  console.log(`Slide ${idx} [${PREFIX_A} vs ${PREFIX_B}]: ${status}`)
  if (diffPixels > 0) allIdentical = false
}

console.log()
console.log(allIdentical ? '✓ ALL SLIDES PIXEL-IDENTICAL' : '✗ DIFFERENCES DETECTED')
