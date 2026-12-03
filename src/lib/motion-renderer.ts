// src/lib/motion-renderer.ts
import puppeteer, { Browser } from 'puppeteer'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import type { MotionTemplateSpec, MotionTypographyRole } from './motion-templates/types'

// ─── Puppeteer browser singleton (independent of slide-renderer.ts) ──────────

let browserInstance: Browser | null = null

async function getBrowser(): Promise<Browser> {
  if (!browserInstance) {
    browserInstance = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    })
  }
  return browserInstance
}

export async function closeMotionBrowser(): Promise<void> {
  if (browserInstance) {
    await browserInstance.close()
    browserInstance = null
  }
}

// ─── ffmpeg helper ─────────────────────────────────────────────────────────

export function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-2000)}`))
    })
  })
}

// ─── shared HTML helpers ──────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const GOOGLE_FONT_PARAM: Record<MotionTypographyRole['font'], string> = {
  barlow: 'Barlow+Condensed:wght@400;700;900',
  inter: 'Inter:wght@400;700;900',
  'space-grotesk': 'Space+Grotesk:wght@400;700',
  'dm-sans': 'DM+Sans:wght@400;700;900',
  archivo: 'Archivo:wght@400;700;900',
  'ibm-plex-mono': 'IBM+Plex+Mono:wght@400;500;700',
  // Same family/weights as slide-renderer.ts's FONT_REGISTRY['playfair'] —
  // already proven working in this codebase's Puppeteer pipeline (the
  // carousel renderer), reused here for Magazine-Split instead of an
  // unproven font (Fraunces was a Figma-mock-only placeholder).
  playfair: 'Playfair+Display:ital,wght@0,400;0,700;0,900;1,400;1,700',
}

const CSS_FONT_FAMILY: Record<MotionTypographyRole['font'], string> = {
  barlow: "'Barlow Condensed', sans-serif",
  inter: "'Inter', sans-serif",
  'space-grotesk': "'Space Grotesk', sans-serif",
  'dm-sans': "'DM Sans', sans-serif",
  archivo: "'Archivo', sans-serif",
  'ibm-plex-mono': "'IBM Plex Mono', monospace",
  playfair: "'Playfair Display', serif",
}

function fontGoogleParam(font: MotionTypographyRole['font']): string {
  return GOOGLE_FONT_PARAM[font]
}

function fontCssFamily(font: MotionTypographyRole['font']): string {
  return CSS_FONT_FAMILY[font]
}

function fontLinksFor(fonts: MotionTypographyRole['font'][]): string {
  return [...new Set(fonts)]
    .map((f) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${fontGoogleParam(f)}&display=swap">`)
    .join('')
}

function backgroundTreatmentCSS(spec: MotionTemplateSpec): string {
  if (spec.backgroundTreatment === 'grid') {
    return `background-image: linear-gradient(${spec.palette.panelBackground}22 1px, transparent 1px), linear-gradient(90deg, ${spec.palette.panelBackground}22 1px, transparent 1px); background-size: 60px 60px;`
  }
  if (spec.backgroundTreatment === 'dots') {
    return `background-image: radial-gradient(${spec.palette.panelBackground}33 2px, transparent 2px); background-size: 66px 66px;`
  }
  if (spec.backgroundTreatment === 'gradient') {
    return `background-image: linear-gradient(160deg, ${spec.palette.background}, ${spec.palette.panelBackground});`
  }
  return ''
}

// Parses *word* / *phrase* markup into an italic, lighter-weight span — same
// convention as slide-renderer.ts's contrast-italic spans (CLAUDE.md: "the
// *word* markup = italic-contrast span"), reused here so headline content
// generated upstream (motion-script.ts / Claude) can carry the same emphasis
// syntax across both the carousel and motion-deck renderers. Theme-agnostic:
// plain text with no asterisks renders unchanged.
function renderEmphasisSpans(text: string): string {
  return text
    .split(/\*([^*]+)\*/g)
    .map((part, i) => (i % 2 === 1
      ? `<em style="font-style:italic;font-weight:400;">${escapeHtml(part)}</em>`
      : escapeHtml(part)))
    .join('')
}

async function captureFullPageFrame(html: string, outPath: string): Promise<void> {
  const browser = await getBrowser()
  const page = await browser.newPage()
  try {
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 })
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 })
    await page.evaluate(() => document.fonts.ready)
    const shot = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1080, height: 1920 } })
    await fs.writeFile(outPath, Buffer.from(shot))
  } finally {
    await page.close()
  }
}

// ─── scene render context (brand + position, optional at every layer) ─────
// Carries the data no scene HTML function has today: brand handle/name and
// this scene's position in the deck (index/total/role — HOOK/FEATURE/WRAP).
// Entirely optional — omitted, every scene renders byte-for-byte as before
// (existing fixture scripts and callers need zero changes). Task 2+ wires
// this into actual chrome HTML; Task 1 only proves it arrives correctly.

export interface MotionSceneRenderContext {
  brand?: { handle: string; brandName: string }
  index?: number
  total?: number
  role?: string
}

// Gated behind an explicit env flag (off by default) rather than removed —
// still useful while Tasks 3-4 wire chrome fragments into real scene HTML,
// zero-cost/zero-noise in every other run since it's never set in .env.local.
function logSceneContext(sceneType: string, context?: MotionSceneRenderContext): void {
  if (!context || process.env.MOTION_DEBUG_CONTEXT !== '1') return
  console.log(`[MotionRenderer] scene context — type:${sceneType} index:${context.index}/${context.total} role:${context.role} handle:${context.brand?.handle}`)
}

// ─── chrome fragments (brand handle, index numeral, ghost numeral) ────────
// Theme-agnostic HTML fragments mirroring slide-renderer.ts's topbarIndicator/
// .big-num/.ghost-num pattern — built independently here (Motion Deck's
// MotionTemplateSpec is a different shape from slide-renderer.ts's
// BrandContext/ThemeSpec, see docs/MOTION_THEME_SYSTEM.md), NOT by importing
// from slide-renderer.ts. All colors/fonts come from `spec` tokens — zero
// hardcoded hex. Each fn returns '' when `ctx` lacks the fields it needs, so
// a scene that doesn't pass a context renders identically to today. Not
// wired into any scene HTML yet (Tasks 3-4) — fragments only, this task.

function formatIndex(n: number): string {
  return String(n).padStart(2, '0')
}

// Brand handle (left) + "N° 0X / 0N · ROLE" (right). Self-contained inline
// styles (no dependency on a scene's own <style> block) so it can be dropped
// into any scene's <body> without class-name collisions.
export function topbarFragment(spec: MotionTemplateSpec, ctx?: MotionSceneRenderContext): string {
  if (!ctx?.brand?.handle || ctx.index == null || ctx.total == null || !ctx.role) return ''
  const f = spec.typography.footer
  return `<div style="position:absolute;top:56px;left:64px;right:64px;z-index:2;display:flex;justify-content:space-between;align-items:center;opacity:.5;font-family:${fontCssFamily(f.font)};font-size:${f.sizePx}px;font-weight:500;letter-spacing:.03em;color:${f.color};">
    <span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${spec.palette.accent};margin-right:8px;vertical-align:middle;"></span>@${escapeHtml(ctx.brand.handle)}</span>
    <span>N° ${formatIndex(ctx.index)} / ${formatIndex(ctx.total)} · ${escapeHtml(ctx.role)}</span>
  </div>`
}

// Oversized accent-colored index numeral (01, 02...), meant to sit beside a
// scene's headline. Flow element (not absolutely positioned) — the scene
// wiring it in (Task 3/4) places it in a flex row next to the headline block,
// same layout role as slide-renderer.ts's .big-num.
export function bigNumFragment(spec: MotionTemplateSpec, ctx?: MotionSceneRenderContext): string {
  if (ctx?.index == null) return ''
  const h = spec.typography.headline
  return `<div style="font-family:${fontCssFamily(h.font)};font-weight:900;font-size:190px;line-height:.82;letter-spacing:-.03em;color:${spec.palette.accent};flex-shrink:0;">${formatIndex(ctx.index)}</div>`
}

// Giant translucent background numeral, pinned to a corner. z-index:0 +
// pointer-events:none so it never sits above or intercepts a scene's panel/
// scroll content — the scene wiring it in must keep panel/content at
// z-index:1+ (same convention slide-renderer.ts's `.slide{z-index:1}` uses
// against its own ghost-num at z-index:0).
export function ghostNumFragment(spec: MotionTemplateSpec, ctx?: MotionSceneRenderContext): string {
  if (ctx?.index == null) return ''
  const h = spec.typography.headline
  return `<div style="position:absolute;right:-20px;bottom:-60px;z-index:0;font-family:${fontCssFamily(h.font)};font-weight:900;font-size:560px;line-height:1;letter-spacing:-.05em;color:${h.color};opacity:.04;pointer-events:none;">${formatIndex(ctx.index)}</div>`
}

// ─── static scene ──────────────────────────────────────────────────────────

export interface StaticSceneContent {
  headline: string
  body?: string
}

function staticSceneHtml(spec: MotionTemplateSpec, content: StaticSceneContent, context?: MotionSceneRenderContext): string {
  logSceneContext('static', context)
  const h = spec.typography.headline
  const b = spec.typography.body
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor([h.font, b.font])}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)};
      display:flex;flex-direction:column;justify-content:center;}
    .content-wrap{padding:0 64px;}
    .headline{font-family:${fontCssFamily(h.font)};font-size:${h.sizePx}px;font-weight:${h.weight ?? 900};color:${h.color};line-height:1.02;letter-spacing:-.01em;}
    .body{margin-top:32px;font-family:${fontCssFamily(b.font)};font-size:${b.sizePx}px;font-weight:${b.weight ?? 400};color:${b.color};line-height:1.3;}
  </style></head><body>
    <div class="content-wrap">
      <div class="headline">${renderEmphasisSpans(content.headline)}</div>
      ${content.body ? `<div class="body">${escapeHtml(content.body)}</div>` : ''}
    </div>
  </body></html>`
}

export async function renderStaticScene(
  spec: MotionTemplateSpec,
  content: StaticSceneContent,
  durationSec: number,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<string> {
  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const framePath = path.join(outputDir, `_frame-static-${suffix}.png`)
  await captureFullPageFrame(staticSceneHtml(spec, content, context), framePath)

  const outPath = path.join(outputDir, `scene-static-${suffix}.mp4`)
  await runFfmpeg([
    '-loop', '1', '-i', framePath,
    '-t', String(durationSec),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    '-vf', 'scale=1080:1920',
    outPath,
  ])
  await fs.unlink(framePath)
  return outPath
}

// ─── CTA scene ─────────────────────────────────────────────────────────────

export interface CtaSceneContent {
  commentTriggerKeyword: string
  offerLine: string
}

// CTA-scoped *word* -> italic + accent-colored span, mirroring cover's
// renderCoverHeadline. Deliberately NOT sharing renderEmphasisSpans (used by
// static/scroll/list-array) — this task's scope is ctaSceneHtml only.
function renderCtaAccentLine(spec: MotionTemplateSpec, text: string): string {
  return text
    .split(/\*([^*]+)\*/g)
    .map((part, i) => (i % 2 === 1
      ? `<em style="font-style:italic;font-weight:700;color:${spec.palette.accent};">${escapeHtml(part)}</em>`
      : escapeHtml(part)))
    .join('')
}

function ctaSceneHtml(spec: MotionTemplateSpec, content: CtaSceneContent, context?: MotionSceneRenderContext): string {
  logSceneContext('cta', context)
  const h = spec.typography.headline
  const f = spec.typography.footer
  const topbarHtml = topbarFragment(spec, context)
  const ghostNumHtml = ghostNumFragment(spec, context)
  const handleLineHtml = context?.brand?.handle
    ? `<div class="handle-line"><span style="color:${spec.palette.accent};">@</span>${escapeHtml(context.brand.handle)}</div>`
    : ''
  // No ctx (no topbar) => identical structure/markup to before this task:
  // centered keyword + offer, no chrome. With ctx => full WRAP block
  // (eyebrow, headline, divider, handle-line, offer, follow-button),
  // left-aligned, flowing below the topbar — mirrors slide-renderer.ts's
  // ctaHTML (eyebrow/wrap-headline/divider/handle-line/cta-copy/follow-btn).
  const bodyContent = topbarHtml
    ? `${ghostNumHtml}
    ${topbarHtml}
    <div class="deco-star" style="color:${spec.palette.accent};">&#10035;</div>
    <div class="wrap-block">
      <div class="eyebrow">SAVE &middot; SHARE &middot; FOLLOW</div>
      <div class="keyword">${escapeHtml(content.commentTriggerKeyword)}</div>
      <hr class="divider"/>
      ${handleLineHtml}
      <div class="offer offer-wrap">${renderCtaAccentLine(spec, content.offerLine)}</div>
      <div class="follow-btn">FOLLOW &rarr;</div>
    </div>`
    : `<div class="keyword keyword-center">${escapeHtml(content.commentTriggerKeyword)}</div>
    <div class="offer offer-center">${escapeHtml(content.offerLine)}</div>`
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor([h.font, f.font])}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)};display:flex;flex-direction:column;${topbarHtml ? 'align-items:flex-start;justify-content:flex-start;padding:180px 64px 64px;' : 'align-items:center;justify-content:center;'}}
    .wrap-block{display:flex;flex-direction:column;max-width:920px;}
    .eyebrow{font-family:${fontCssFamily(f.font)};font-size:${f.sizePx}px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${f.color};opacity:.5;margin-bottom:24px;}
    .keyword{font-family:${fontCssFamily(h.font)};font-size:${h.sizePx}px;font-weight:${h.weight ?? 900};color:${spec.palette.accent};text-transform:uppercase;}
    .keyword-center{text-align:center;}
    .divider{width:100%;border:none;border-top:2px solid ${h.color};opacity:.12;margin:36px 0;}
    .handle-line{font-family:${fontCssFamily(h.font)};font-size:56px;font-weight:700;color:${h.color};margin-bottom:28px;}
    .offer{font-family:${fontCssFamily(f.font)};font-size:${f.sizePx}px;font-weight:${f.weight ?? 400};color:${f.color};}
    .offer-wrap{line-height:1.4;}
    .offer-center{text-align:center;padding:0 96px;margin-top:48px;}
    .follow-btn{align-self:flex-start;margin-top:40px;background:${spec.palette.accent};color:${spec.palette.background};padding:18px 48px;border-radius:6px;font-family:${fontCssFamily(f.font)};font-size:24px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;}
    .deco-star{position:absolute;top:56px;right:64px;font-size:100px;font-weight:900;opacity:.9;z-index:1;}
  </style></head><body>
    ${bodyContent}
  </body></html>`
}

export async function renderCtaScene(
  spec: MotionTemplateSpec,
  content: CtaSceneContent,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<string> {
  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const framePath = path.join(outputDir, `_frame-cta-${suffix}.png`)
  await captureFullPageFrame(ctaSceneHtml(spec, content, context), framePath)

  const outPath = path.join(outputDir, `scene-cta-${suffix}.mp4`)
  await runFfmpeg([
    '-loop', '1', '-i', framePath,
    '-t', String(spec.composition.cta.holdSec),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    '-vf', 'scale=1080:1920',
    outPath,
  ])
  await fs.unlink(framePath)
  return outPath
}

// ─── scroll scene ──────────────────────────────────────────────────────────

export interface ScrollSceneContent {
  headline: string
  longformText: string
}

function scrollSceneHtml(spec: MotionTemplateSpec, content: ScrollSceneContent, context?: MotionSceneRenderContext, sceneTypeTag: string = 'scroll'): string {
  logSceneContext(sceneTypeTag, context)
  const h = spec.typography.headline
  const b = spec.typography.panelBody
  const panel = spec.panel
  const panelLeft = panel.position === 'right' ? 'auto' : `${panel.x}px`
  const panelRight = panel.position === 'right' ? `${1080 - panel.x - panel.width}px` : 'auto'
  // .panel-outer is the fixed-size, non-scrolling positioned box: it owns radius/border/clip
  // and is the containing block for .panel-fade, which is why the fade stays pinned to the
  // visible bottom edge. .panel (the actual overflow-y:scroll element) is a plain 100%/100%
  // child — nothing inside it is positioned against .panel-outer, so scrolling it can never
  // drag the fade overlay down with the content (the bug: .panel-fade used to be a child of
  // the scrolling element itself, so it scrolled out of place and a mid-content line ended up
  // under its gradient band instead of the true bottom-edge cutoff).
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor([h.font, b.font])}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)}}
    .headline{position:absolute;top:100px;left:64px;right:64px;font-family:${fontCssFamily(h.font)};font-size:${h.sizePx}px;font-weight:${h.weight ?? 900};color:${h.color};line-height:1.02;}
    .panel-outer{position:absolute;top:${panel.y}px;left:${panelLeft};right:${panelRight};width:${panel.width}px;height:${panel.height}px;border-radius:${panel.radius}px;background:${spec.palette.panelBackground};border:${spec.panelBorder ?? 'none'};overflow:hidden;}
    .panel{width:100%;height:100%;overflow-y:scroll;scrollbar-width:none;}
    .panel::-webkit-scrollbar{display:none;}
    .panel-inner{padding:48px;font-family:${fontCssFamily(b.font)};font-size:${b.sizePx}px;font-weight:${b.weight ?? 400};color:${b.color};line-height:1.5;white-space:pre-wrap;}
    .panel-fade{position:absolute;left:0;right:0;bottom:0;height:120px;background:linear-gradient(to bottom, ${spec.palette.panelBackground}00, ${spec.palette.panelBackground});pointer-events:none;}
  </style></head><body>
    <div class="headline">${renderEmphasisSpans(content.headline)}</div>
    <div class="panel-outer">
      <div class="panel" id="scroll-panel"><div class="panel-inner" id="scroll-content">${escapeHtml(content.longformText)}</div></div>
      <div class="panel-fade"></div>
    </div>
  </body></html>`
}

// ─── static-card scene ─────────────────────────────────────────────────────
// First-class promotion of what used to be renderScrollScene's implicit
// non-overflow fallback: the same headline + dark-card layout, held as one
// static frame, with no dependency on scroll's overflow math. Kept as its
// own function so a future change to scroll's overflow/screencast logic
// cannot silently change this scene's output.

export async function renderStaticCardScene(
  spec: MotionTemplateSpec,
  content: ScrollSceneContent,
  durationSec: number,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<string> {
  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const framePath = path.join(outputDir, `_frame-static-card-${suffix}.png`)
  await captureFullPageFrame(scrollSceneHtml(spec, content, context, 'static-card'), framePath)

  const outPath = path.join(outputDir, `scene-static-card-${suffix}.mp4`)
  await runFfmpeg([
    '-loop', '1', '-i', framePath,
    '-t', String(durationSec),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    '-vf', 'scale=1080:1920',
    outPath,
  ])
  await fs.unlink(framePath)
  return outPath
}

export async function renderScrollScene(
  spec: MotionTemplateSpec,
  content: ScrollSceneContent,
  scrollPxPerSec: number,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<{ path: string; durationSec: number }> {
  await fs.mkdir(outputDir, { recursive: true })
  const browser = await getBrowser()
  const page = await browser.newPage()
  const suffix = crypto.randomBytes(4).toString('hex')
  const outPath = path.join(outputDir, `scene-scroll-${suffix}.mp4`)

  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 })
  await page.setContent(scrollSceneHtml(spec, content, context), { waitUntil: 'load', timeout: 30000 })
  await page.evaluate(() => document.fonts.ready)

  const { contentHeight, panelHeight } = await page.evaluate(() => {
    const inner = document.getElementById('scroll-content')!
    const panel = document.getElementById('scroll-panel')!
    return { contentHeight: inner.scrollHeight, panelHeight: panel.clientHeight }
  })
  const overflowPx = Math.max(0, contentHeight - panelHeight)
  const durationSec = overflowPx > 0 ? overflowPx / scrollPxPerSec : 2

  if (overflowPx <= 0) {
    // Nothing to scroll — delegate to the static-card scene rather than
    // duplicating its frame-capture logic inline.
    await page.close()
    const staticCardPath = await renderStaticCardScene(spec, content, durationSec, outputDir, context)
    return { path: staticCardPath, durationSec }
  }

  const rawPath = path.join(outputDir, `_scroll-raw-${suffix}.webm`) as `${string}.webm`
  try {
    const recorder = await page.screencast({ path: rawPath })

    const fps = 30
    const totalFrames = Math.max(1, Math.round(durationSec * fps))
    const perFramePx = overflowPx / totalFrames
    for (let i = 0; i < totalFrames; i++) {
      const y = Math.round(perFramePx * (i + 1))
      await page.evaluate((yy: number) => {
        document.getElementById('scroll-panel')!.scrollTop = yy
      }, y)
      await new Promise((r) => setTimeout(r, 1000 / fps))
    }

    await recorder.stop()
  } finally {
    await page.close()
  }

  await runFfmpeg([
    '-i', rawPath,
    '-vf', `tpad=stop_mode=clone:stop_duration=${durationSec},scale=1080:1920`,
    '-t', String(durationSec),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    outPath,
  ])
  await fs.unlink(rawPath)

  return { path: outPath, durationSec }
}

// Single-frame-hold scene: capture one HTML frame, loop it for durationSec.
// Shared by cover/prompt-card/screenshot-embed/list-array — all are static
// layouts, same as renderStaticScene/renderCtaScene/renderStaticCardScene.
async function renderHeldFrame(html: string, durationSec: number, outputDir: string, tag: string): Promise<string> {
  await fs.mkdir(outputDir, { recursive: true })
  const suffix = crypto.randomBytes(4).toString('hex')
  const framePath = path.join(outputDir, `_frame-${tag}-${suffix}.png`)
  await captureFullPageFrame(html, framePath)

  const outPath = path.join(outputDir, `scene-${tag}-${suffix}.mp4`)
  await runFfmpeg([
    '-loop', '1', '-i', framePath,
    '-t', String(durationSec),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    '-vf', 'scale=1080:1920',
    outPath,
  ])
  await fs.unlink(framePath)
  return outPath
}

// ─── cover scene ───────────────────────────────────────────────────────────
// Headline + a small decorative accent, no card. Theme-agnostic default:
// a short accent-colored rule beneath the headline. Themes restyle the
// accent element (e.g. theme_brutalist's "decorative accent burst") on top
// of this same content shape — this is the shared, unstyled version.

export interface CoverSceneContent {
  headline: string
  // Optional small letterspaced label above the headline (e.g. topic/series
  // name). motion-script.ts does not populate this yet — real decks render
  // without a kicker until that's scoped separately. Absent => no layout
  // change vs today (see coverSceneHtml).
  kicker?: string
}

// Cover-scoped *word* -> italic + accent-colored span, mirroring
// slide-renderer.ts's renderTitle(). Deliberately NOT sharing the
// renderEmphasisSpans() helper used by static/scroll/list-array — this
// task's scope is coverSceneHtml only, those other scenes must not change.
function renderCoverHeadline(spec: MotionTemplateSpec, text: string): string {
  return text
    .split(/\*([^*]+)\*/g)
    .map((part, i) => (i % 2 === 1
      ? `<em style="font-style:italic;font-weight:700;color:${spec.palette.accent};">${escapeHtml(part)}</em>`
      : escapeHtml(part)))
    .join('')
}

function coverSceneHtml(spec: MotionTemplateSpec, content: CoverSceneContent, context?: MotionSceneRenderContext): string {
  logSceneContext('cover', context)
  const h = spec.typography.headline
  const f = spec.typography.footer
  // Theme-agnostic default: a short accent-colored rule. Themes that want more presence
  // (e.g. theme_brutalist's decorative burst) set coverAccentSvg — same currentColor
  // convention as slide-renderer.ts's SVG_ACCENTS, wrapped in an element whose CSS color
  // is the resolved accent.
  const accentHtml = spec.coverAccentSvg
    ? `<div class="accent-svg" style="color:${spec.palette.accent};">${spec.coverAccentSvg}</div>`
    : `<div class="accent-rule"></div>`
  const topbarHtml = topbarFragment(spec, context)
  const bigNumHtml = bigNumFragment(spec, context)
  const ghostNumHtml = ghostNumFragment(spec, context)
  const kickerHtml = content.kicker ? `<div class="kicker">${escapeHtml(content.kicker)}</div>` : ''
  // No ctx (no index) => identical structure/markup to before this task: a
  // single centered headline block, no big-num row. With ctx => big-num
  // beside a left-aligned kicker+headline text-block, same pattern as
  // slide-renderer.ts's .slide-header (.big-num + .title-block).
  const headlineBlock = bigNumHtml
    ? `<div class="content-row">
        ${bigNumHtml}
        <div class="text-block">
          ${kickerHtml}
          <div class="headline headline-left">${renderCoverHeadline(spec, content.headline)}</div>
        </div>
      </div>`
    : `${kickerHtml}<div class="headline headline-center">${renderCoverHeadline(spec, content.headline)}</div>`
  const fonts = topbarHtml || kickerHtml ? [h.font, f.font] : [h.font]
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor(fonts)}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:64px;}
    .content-row{display:inline-flex;align-items:flex-start;gap:32px;}
    .text-block{display:flex;flex-direction:column;}
    .kicker{font-family:${fontCssFamily(f.font)};font-size:${f.sizePx}px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${f.color};opacity:.6;margin-bottom:16px;}
    .headline{font-family:${fontCssFamily(h.font)};font-size:${h.sizePx}px;font-weight:${h.weight ?? 900};color:${h.color};line-height:1.02;}
    .headline-center{text-align:center;padding:0 80px;}
    .headline-left{text-align:left;}
    .accent-rule{width:120px;height:8px;border-radius:4px;background:${spec.palette.accent};}
    .accent-svg{display:flex;align-items:center;justify-content:center;}
  </style></head><body>
    ${ghostNumHtml}
    ${topbarHtml}
    ${headlineBlock}
    ${accentHtml}
  </body></html>`
}

export async function renderCoverScene(
  spec: MotionTemplateSpec,
  content: CoverSceneContent,
  durationSec: number,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<string> {
  return renderHeldFrame(coverSceneHtml(spec, content, context), durationSec, outputDir, 'cover')
}

// ─── prompt-card scene ─────────────────────────────────────────────────────
// Dark-card-on-light-bg layout styled like a chat/prompt UI: a command-tag
// pill, the prompt text, and a send-button element. Theme-agnostic default:
// plain pill + plain circular button. Themes restyle both on top of this
// same content shape (e.g. theme_brutalist's rust-orange send button).

export interface PromptCardSceneContent {
  commandTag: string
  promptText: string
}

function promptCardSceneHtml(spec: MotionTemplateSpec, content: PromptCardSceneContent, context?: MotionSceneRenderContext): string {
  logSceneContext('prompt-card', context)
  const b = spec.typography.panelBody
  const panel = spec.panel
  const panelLeft = panel.position === 'right' ? 'auto' : `${panel.x}px`
  const panelRight = panel.position === 'right' ? `${1080 - panel.x - panel.width}px` : 'auto'
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor([b.font])}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)}}
    .panel{position:absolute;top:${panel.y}px;left:${panelLeft};right:${panelRight};width:${panel.width}px;height:${panel.height}px;border-radius:${panel.radius}px;background:${spec.palette.panelBackground};border:${spec.panelBorder ?? 'none'};padding:48px;display:flex;flex-direction:column;}
    .tag{align-self:flex-start;padding:10px 22px;border-radius:999px;background:${spec.palette.accent};color:${spec.palette.background};font-family:${fontCssFamily(b.font)};font-size:24px;font-weight:700;}
    .prompt{margin-top:32px;font-family:${fontCssFamily(b.font)};font-size:${b.sizePx}px;font-weight:${b.weight ?? 400};color:${b.color};line-height:1.5;white-space:pre-wrap;flex:1;}
    .send{align-self:flex-end;width:72px;height:72px;border-radius:50%;background:${spec.palette.accent};display:flex;align-items:center;justify-content:center;font-size:32px;color:${spec.palette.background};}
  </style></head><body>
    <div class="panel">
      <div class="tag">${escapeHtml(content.commandTag)}</div>
      <div class="prompt">${escapeHtml(content.promptText)}</div>
      <div class="send">&#10148;</div>
    </div>
  </body></html>`
}

export async function renderPromptCardScene(
  spec: MotionTemplateSpec,
  content: PromptCardSceneContent,
  durationSec: number,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<string> {
  return renderHeldFrame(promptCardSceneHtml(spec, content, context), durationSec, outputDir, 'prompt-card')
}

// ─── screenshot-embed scene ────────────────────────────────────────────────
// Headline + card containing an embedded image region. imagePath ultimately
// traces back to user-submitted input (job.userImageUrls, set via the
// public /api/topics/promote request body) — never pass it to Puppeteer's
// <img src> directly, that lets an attacker make the server fetch arbitrary
// URLs (SSRF: internal services, cloud metadata endpoints, etc). Instead,
// fetch it ourselves with a strict allowlist and content-type check, then
// inline the verified bytes as a data URI — Puppeteer never issues a
// request an attacker influenced.

const ALLOWED_IMAGE_HOST = 'res.cloudinary.com'

async function fetchImageAsDataUri(imagePath: string): Promise<string> {
  let url: URL
  try {
    url = new URL(imagePath)
  } catch {
    throw new Error(`[MotionRenderer] screenshot-embed imagePath is not a valid URL: ${imagePath}`)
  }
  if (url.protocol !== 'https:') {
    throw new Error(`[MotionRenderer] screenshot-embed imagePath must be https: ${imagePath}`)
  }
  if (url.hostname !== ALLOWED_IMAGE_HOST) {
    throw new Error(`[MotionRenderer] screenshot-embed imagePath host not allowed (expected ${ALLOWED_IMAGE_HOST}): ${url.hostname}`)
  }

  const resp = await fetch(url)
  if (!resp.ok) {
    throw new Error(`[MotionRenderer] screenshot-embed image fetch failed (HTTP ${resp.status}): ${imagePath}`)
  }
  const contentType = resp.headers.get('content-type') ?? ''
  if (!contentType.startsWith('image/')) {
    throw new Error(`[MotionRenderer] screenshot-embed URL did not return an image (content-type: ${contentType}): ${imagePath}`)
  }
  const buf = Buffer.from(await resp.arrayBuffer())
  return `data:${contentType};base64,${buf.toString('base64')}`
}

export interface ScreenshotEmbedSceneContent {
  headline: string
  imagePath: string
  commandTag?: string    // e.g. "/screenshot" — short label identifying what's embedded
  caption?: string       // one-line caption rendered below the image, inside the card
}

// Inner radius for the nested image region — one step down from the panel's own radius
// on the 3/4/6/8/16/20 scale, so the card reads as a frame around the image rather than
// the image bleeding edge-to-edge inside the rounded panel.
const SCREENSHOT_IMAGE_RADIUS = 16

async function screenshotEmbedSceneHtml(spec: MotionTemplateSpec, content: ScreenshotEmbedSceneContent, context?: MotionSceneRenderContext): Promise<string> {
  logSceneContext('screenshot-embed', context)
  const h = spec.typography.headline
  const f = spec.typography.footer
  const panel = spec.panel
  const panelLeft = panel.position === 'right' ? 'auto' : `${panel.x}px`
  const panelRight = panel.position === 'right' ? `${1080 - panel.x - panel.width}px` : 'auto'
  const imageDataUri = await fetchImageAsDataUri(content.imagePath)
  const tagHtml = content.commandTag
    ? `<div class="tag">${escapeHtml(content.commandTag)}</div>`
    : ''
  const captionHtml = content.caption
    ? `<div class="caption">${escapeHtml(content.caption)}</div>`
    : ''
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor([h.font, f.font])}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)}}
    .headline{position:absolute;top:100px;left:64px;right:64px;font-family:${fontCssFamily(h.font)};font-size:${h.sizePx}px;font-weight:${h.weight ?? 900};color:${h.color};line-height:1.02;}
    .panel{position:absolute;top:${panel.y}px;left:${panelLeft};right:${panelRight};width:${panel.width}px;height:${panel.height}px;border-radius:${panel.radius}px;background:${spec.palette.panelBackground};border:${spec.panelBorder ?? 'none'};padding:28px;display:flex;flex-direction:column;gap:16px;overflow:hidden;}
    .tag{align-self:flex-start;padding:8px 18px;border-radius:999px;background:${spec.palette.accent};color:${spec.palette.background};font-family:${fontCssFamily(h.font)};font-size:20px;font-weight:700;flex-shrink:0;}
    .image-frame{flex:1;border-radius:${SCREENSHOT_IMAGE_RADIUS}px;overflow:hidden;min-height:0;}
    .image-frame img{width:100%;height:100%;object-fit:cover;display:block;}
    .caption{font-family:${fontCssFamily(f.font)};font-size:${f.sizePx}px;font-weight:${f.weight ?? 400};color:${f.color};opacity:.7;flex-shrink:0;}
  </style></head><body>
    <div class="headline">${renderEmphasisSpans(content.headline)}</div>
    <div class="panel">
      ${tagHtml}
      <div class="image-frame"><img src="${imageDataUri}" /></div>
      ${captionHtml}
    </div>
  </body></html>`
}

export async function renderScreenshotEmbedScene(
  spec: MotionTemplateSpec,
  content: ScreenshotEmbedSceneContent,
  durationSec: number,
  outputDir: string,
  context?: MotionSceneRenderContext,
): Promise<string> {
  const html = await screenshotEmbedSceneHtml(spec, content, context)
  return renderHeldFrame(html, durationSec, outputDir, 'screenshot-embed')
}

// ─── list-array scene ──────────────────────────────────────────────────────
// Variable-length array of {index, text} rows — table-of-contents style,
// powers theme_gridindex. Theme-agnostic default: accent-colored index,
// hairline divider between rows. Optional headline above the list.

export interface ListArraySceneContent {
  headline?: string
  items: Array<{ index: number; text: string }>
}

function listArraySceneHtml(spec: MotionTemplateSpec, content: ListArraySceneContent): string {
  const h = spec.typography.headline
  const b = spec.typography.body
  const rows = content.items.map(item => `
    <div class="row">
      <span class="idx">${String(item.index).padStart(2, '0')}</span>
      <span class="text">${escapeHtml(item.text)}</span>
    </div>`).join('')
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinksFor([h.font, b.font])}
  <style>
    *{margin:0;padding:0;box-sizing:border-box;}
    body{width:1080px;height:1920px;overflow:hidden;background:${spec.palette.background};${backgroundTreatmentCSS(spec)};padding:100px 64px;}
    .headline{font-family:${fontCssFamily(h.font)};font-size:${Math.round(h.sizePx * 0.6)}px;font-weight:${h.weight ?? 900};color:${h.color};line-height:1.05;margin-bottom:48px;}
    .row{display:flex;align-items:baseline;gap:28px;padding:28px 0;border-bottom:1px solid ${spec.palette.accent}33;}
    .idx{font-family:${fontCssFamily(h.font)};font-size:36px;font-weight:900;color:${spec.palette.accent};flex-shrink:0;}
    .text{font-family:${fontCssFamily(b.font)};font-size:${b.sizePx}px;font-weight:${b.weight ?? 400};color:${b.color};line-height:1.35;}
  </style></head><body>
    ${content.headline ? `<div class="headline">${renderEmphasisSpans(content.headline)}</div>` : ''}
    ${rows}
  </body></html>`
}

export async function renderListArrayScene(
  spec: MotionTemplateSpec,
  content: ListArraySceneContent,
  durationSec: number,
  outputDir: string,
): Promise<string> {
  return renderHeldFrame(listArraySceneHtml(spec, content), durationSec, outputDir, 'list-array')
}
