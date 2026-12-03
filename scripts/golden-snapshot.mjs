/**
 * Golden snapshot renderer — renders 4 fixed slides via the real renderSlide() path.
 * Usage:
 *   node scripts/golden-snapshot.mjs before           → ./golden/before_01..04.png (DEFAULT_THEME)
 *   node scripts/golden-snapshot.mjs after            → ./golden/after_01..04.png  (DEFAULT_THEME)
 *   node scripts/golden-snapshot.mjs editorial editorial → ./golden/editorial_01..04.png (THEME_EDITORIAL)
 *
 * Args: PREFIX [THEME_NAME]
 *   THEME_NAME: default | editorial  (default: "default")
 *
 * Uses jiti to load slide-renderer.ts without a full build.
 */
import { fileURLToPath, pathToFileURL } from 'url'
import { dirname, join } from 'path'
import fs from 'fs'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = dirname(__filename)
const ROOT       = join(__dirname, '..')
const PREFIX     = process.argv[2] ?? 'before'
const THEME_NAME = process.argv[3] ?? 'default'

// jiti from pnpm store
const jitiPath = join(ROOT, 'node_modules/.pnpm/jiti@1.21.7/node_modules/jiti/lib/index.js')
const { default: makeJiti } = await import(pathToFileURL(jitiPath).href)
const jiti = makeJiti(__filename, { interopDefault: true, cache: false })

// Load TypeScript module
const { renderSlide, closeBrowser, loadLogoFromPath, FONT_REGISTRY, THEMES } = jiti(join(ROOT, 'src/lib/slide-renderer.ts'))

const theme = THEMES[THEME_NAME]
if (!theme) {
  console.error(`Unknown theme "${THEME_NAME}". Available: ${Object.keys(THEMES).join(', ')}`)
  process.exit(1)
}
console.log(`Theme: ${THEME_NAME}`)

// Load profile for brand context
const profile = JSON.parse(fs.readFileSync(join(ROOT, 'data/profile/profile.json'), 'utf-8'))
const handle  = (profile.instagramHandle || 'yourbrand').replace(/^@/, '')

// Minimal BrandContext matching what slide-design.ts builds
const logoBase64 = profile.brandLogoPath ? loadLogoFromPath(profile.brandLogoPath) : null

const { BrandStyleSchema } = jiti(join(ROOT, 'src/lib/schemas.ts'))
const brandStyle  = BrandStyleSchema.parse(profile.brandStyle ?? {})
const primaryPal  = brandStyle.palette.find(p => p.isPrimary)
const accentColor = primaryPal?.hex || profile.accentColor || '#B5421A'
const bodyFontKey = brandStyle.textStyles.body.font || profile.defaultFont || 'barlow'
const bodyFontEntry = FONT_REGISTRY[bodyFontKey] ?? FONT_REGISTRY['barlow']

const brand = {
  handle,
  brandName:    profile.brandName || '',
  logoBase64,
  accentColor,
  bodyFont:     bodyFontEntry.css,
  bodyFontUrl:  bodyFontEntry.url,
  brandStyle,
}

// Fixed slide data (from job 2026-06-19 manifest)
const JOB_ID = '2026-06-19'
const allSlides = [
  { id: 1, type: 'hook',    title: 'THREE TOOLS. *Zero* CODING. YOUR ENTIRE BUSINESS AUTOMATED.', copy: 'Most SMBs are still doing manually what AI handles in seconds. That ends today.' },
  { id: 2, type: 'content', title: 'CHATGPT: YOUR *always-on* EMPLOYEE', copy: 'Drafts emails, writes SOPs, answers customer FAQs. Works 24/7. Never calls in sick.' },
  { id: 3, type: 'content', title: 'CLAUDE: THE *deep thinker* IN YOUR STACK', copy: 'Long documents, nuanced reasoning, careful outputs. Use Claude when accuracy beats speed.' },
  { id: 6, type: 'cta',     title: 'SAVE THIS. BUILD YOUR *AI stack* THIS WEEK.', copy: 'Follow Acme Studio for the no-code automation playbooks SMB owners actually use.' },
]

// Render slides: 1 (hook), 2 (content), 3 (content), 6 (cta) → positions 1..4 in output
const RENDER_PLAN = [
  { slide: allSlides[0], num: 1 },
  { slide: allSlides[1], num: 2 },
  { slide: allSlides[2], num: 3 },
  { slide: allSlides[3], num: 6 },
]

const outDir = join(ROOT, 'golden')
fs.mkdirSync(outDir, { recursive: true })

try {
  for (let i = 0; i < RENDER_PLAN.length; i++) {
    const { slide, num } = RENDER_PLAN[i]
    const outIdx = String(i + 1).padStart(2, '0')
    const outPath = join(outDir, `${PREFIX}_${outIdx}.png`)

    console.log(`Rendering ${PREFIX}_${outIdx}.png  [slide ${num} · ${slide.type}]`)
    const buf = await renderSlide(slide, num, 6, brand, allSlides, JOB_ID, theme)
    fs.writeFileSync(outPath, buf)
    console.log(`  ✓ ${Math.round(buf.length / 1024)}KB → ${outPath}`)
  }
} finally {
  await closeBrowser()
}
console.log(`Done. ${RENDER_PLAN.length} slides written to ./golden/${PREFIX}_*.png`)
