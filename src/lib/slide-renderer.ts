/**
 * Slide Renderer — HTML-to-PNG via Puppeteer.
 * All brand tokens (handle, logo, accent color, body font) come from BrandContext.
 * No Pix60 references — the content brand is injected at render time.
 * 1080×1350px output.
 */

import puppeteer, { Browser } from 'puppeteer'
import https from 'https'
import fs from 'fs'
import path from 'path'
import type { BrandStyle, PaletteColor } from './schemas'
import { getKey } from './keys'

// ─── Font registry ────────────────────────────────────────────────────────────

export const FONT_REGISTRY: Record<string, { css: string; url: string; label: string }> = {
  'barlow-condensed': { css: "'Barlow Condensed', sans-serif", url: 'Barlow+Condensed:wght@400;700;800;900', label: 'Barlow Condensed' },
  'barlow':           { css: "'Barlow', sans-serif",           url: 'Barlow:wght@400;500;600',               label: 'Barlow'           },
  'inter':            { css: "'Inter', sans-serif",            url: 'Inter:wght@400;500;600',                label: 'Inter'            },
  'space-grotesk':    { css: "'Space Grotesk', sans-serif",    url: 'Space+Grotesk:wght@400;500;600',        label: 'Space Grotesk'    },
  'dm-sans':          { css: "'DM Sans', sans-serif",          url: 'DM+Sans:wght@400;500;600',              label: 'DM Sans'          },
  'playfair':         { css: "'Playfair Display', serif",      url: 'Playfair+Display:ital,wght@0,400;0,700;0,900;1,400;1,700', label: 'Playfair Display' },
}

// ─── Brand context (injected per render) ──────────────────────────────────────

export interface BrandContext {
  handle: string          // without @, e.g. "yourbrand"
  brandName: string       // e.g. "Your Brand"
  logoBase64: string | null
  accentColor: string     // hex — primary palette color or legacy accentColor
  bodyFont: string        // CSS font-family (legacy, used as body fallback)
  bodyFontUrl: string     // Google Fonts URL fragment (legacy)
  brandStyle: BrandStyle  // full type system
}

// ─── Theme specification ──────────────────────────────────────────────────────
// Owns every visual decision NOT already covered by BrandContext/brandStyle.
// DEFAULT_THEME reproduces the original hardcoded literals exactly.

export interface ThemeSpec {
  accentFont: string          // css font-family — big-num, handle-line, deco-star, ghost-num
  contrastFont: string        // css font-family — italic *word* spans via renderTitle()
  slidePadding: string        // css shorthand — .slide padding
  ghostNumOpacity: number     // 0..1 — watermark ghost number opacity
  ghostNumSize: number        // px — watermark ghost number font-size
  decorativeElements: string[]// HTML strings — cycled by accentIdx on content slides (no brand badge)
  decorativeOpacity: number   // 0..1 — opacity of the decorative element wrapper
  watermarkOpacity: number    // 0..1 — brand logo watermark opacity
  topbarStyle: 'dot' | 'line' | 'none'  // left indicator in topbar
}

// DEFAULT_THEME — values mirror the original hardcoded literals.
// Defined after SVG_ACCENTS (which provides the decorativeElements array).
// eslint-disable-next-line prefer-const
export let DEFAULT_THEME: ThemeSpec  // initialised below after SVG_ACCENTS

// ─── Color resolution ─────────────────────────────────────────────────────────

function resolveColor(colorId: string, autoColor: string, palette: PaletteColor[]): string {
  if (!colorId || colorId === 'auto') return autoColor
  if (colorId === 'black')  return '#111111'
  if (colorId === 'white')  return '#F5F0E8'
  return palette.find(p => p.id === colorId)?.hex ?? autoColor
}

interface ResolvedRole { fontCss: string; size: number; color: string; isAuto: boolean }
interface ResolvedStyles { title: ResolvedRole; subheading: ResolvedRole; body: ResolvedRole; footer: ResolvedRole }

function resolveStyles(brandStyle: BrandStyle, fg: string): ResolvedStyles {
  const palette = brandStyle.palette
  const ts = brandStyle.textStyles
  const resolve = (role: typeof ts.title): ResolvedRole => ({
    fontCss:  FONT_REGISTRY[role.font]?.css ?? "'Barlow', sans-serif",
    size:     role.size,
    color:    resolveColor(role.colorId, fg, palette),
    isAuto:   role.colorId === 'auto' || !role.colorId,
  })
  return {
    title:      resolve(ts.title),
    subheading: resolve(ts.subheading),
    body:       resolve(ts.body),
    footer:     resolve(ts.footer),
  }
}

// Collect all Google Font URLs needed for a render
function collectFontUrls(brandStyle: BrandStyle): string[] {
  const ts = brandStyle.textStyles
  const keys = new Set([ts.title.font, ts.subheading.font, ts.body.font, ts.footer.font])
  // Always load Barlow Condensed (big nums, ghost) and Playfair (italic titles)
  keys.add('barlow-condensed')
  keys.add('playfair')
  return [...keys].map(k => FONT_REGISTRY[k]?.url).filter(Boolean) as string[]
}

export function loadLogoFromPath(logoPath: string): string | null {
  if (!logoPath) return null
  const full = path.isAbsolute(logoPath) ? logoPath : path.join(process.cwd(), logoPath)
  try {
    const buf = fs.readFileSync(full)
    const ext = path.extname(logoPath).toLowerCase()
    const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.webp' ? 'image/webp' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png'
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

// ─── Palette library (one per carousel, deterministic by job id) ─────────────

interface Palette { name: string; surfaceA: string; surfaceB: string; ink: string; accent: string }

const PALETTES: Palette[] = [
  { name: 'Ember',       surfaceA: '#C2451E', surfaceB: '#17120F', ink: '#F4EDE4', accent: '#FF8A5C' },
  { name: 'CarbonGold',  surfaceA: '#1E1B17', surfaceB: '#0C0A08', ink: '#F3ECE0', accent: '#E0A422' },
  { name: 'DeepTeal',    surfaceA: '#0E5C57', surfaceB: '#08221F', ink: '#EAF6F2', accent: '#58D7C1' },
  { name: 'RoyalIndigo', surfaceA: '#2E2A6B', surfaceB: '#11102B', ink: '#ECEAFB', accent: '#9385FF' },
  { name: 'CrimsonWine', surfaceA: '#7A1F2B', surfaceB: '#1E0E10', ink: '#F7E8E6', accent: '#FF7B7B' },
  { name: 'ForestMoss',  surfaceA: '#1F4D2E', surfaceB: '#0C1A12', ink: '#EAF3EA', accent: '#74D188' },
  { name: 'Cobalt',      surfaceA: '#163E91', surfaceB: '#0A1226', ink: '#E8EEFB', accent: '#5AA0FF' },
  { name: 'PlumMagenta', surfaceA: '#5C1E5A', surfaceB: '#1A0C1A', ink: '#F6E9F4', accent: '#E579D2' },
]

function selectPalette(seed: string): Palette {
  // djb2-style hash — distributes well across short strings like dates+titles
  let hash = 5381
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) + hash) ^ seed.charCodeAt(i)
    hash = hash >>> 0 // keep unsigned 32-bit
  }
  return PALETTES[hash % PALETTES.length]
}

// ─── AI-powered brand detection (any product/tool, no hardcoded list) ────────

interface BrandInfo { domain: string; label: string }

// In-process cache: text → result (avoids duplicate Haiku calls within a render job)
const _brandCache = new Map<string, BrandInfo | null>()

async function detectBrand(text: string): Promise<BrandInfo | null> {
  const key = text.slice(0, 200)
  if (_brandCache.has(key)) return _brandCache.get(key)!

  const apiKey = getKey('ANTHROPIC_API_KEY')
  if (!apiKey) return null

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 60,
        system: 'Extract the product or company name ONLY if it is explicitly mentioned by name in the slide text. Do NOT infer or guess. Respond ONLY with valid JSON: {"domain":"example.com","label":"ProductName"} — use the official website domain. Respond with null (no quotes, no markdown) if no product name is explicitly present.',
        messages: [{ role: 'user', content: `Slide text: ${key}` }],
      }),
    })
    if (!res.ok) { _brandCache.set(key, null); return null }
    const json = await res.json() as { content: Array<{ text: string }> }
    const rawText = (json.content?.[0]?.text ?? 'null').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    const parsed = JSON.parse(rawText) as BrandInfo | null
    _brandCache.set(key, parsed)
    return parsed
  } catch {
    _brandCache.set(key, null)
    return null
  }
}

async function fetchLogoBase64(domain: string): Promise<string | null> {
  return new Promise(resolve => {
    const url = `https://icons.duckduckgo.com/ip3/${domain}.ico`
    https.get(url, { timeout: 5000 }, res => {
      if (res.statusCode !== 200) { res.resume(); resolve(null); return }
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const ct = res.headers['content-type'] ?? 'image/png'
        resolve(`data:${ct};base64,${Buffer.concat(chunks).toString('base64')}`)
      })
      res.on('error', () => resolve(null))
    }).on('error', () => resolve(null))
  })
}

// ─── Slide backgrounds ────────────────────────────────────────────────────────

type SlideType = 'hook' | 'content' | 'cta'

function getBg(type: SlideType, contentIndex: number, p: Palette): string {
  if (type === 'hook') return p.surfaceA
  if (type === 'cta')  return p.surfaceB
  return contentIndex % 2 === 0 ? p.surfaceA : p.surfaceB
}

// ─── Typography helpers ───────────────────────────────────────────────────────

function renderTitle(title: string, accentColor: string, theme: ThemeSpec = DEFAULT_THEME): string {
  return title.replace(/\*([^*]+)\*/g, (_, t) =>
    `<span style="font-family:${theme.contrastFont};font-style:italic;font-weight:700;text-transform:none;color:${accentColor};">${t}</span>`
  )
}

// ─── Topbar left indicator ────────────────────────────────────────────────────

function topbarIndicator(theme: ThemeSpec, accent: string): string {
  if (theme.topbarStyle === 'none') return ''
  if (theme.topbarStyle === 'line') {
    return `<span style="display:inline-block;width:20px;height:2px;background:${accent};margin-right:10px;vertical-align:middle;"></span>`
  }
  // default: 'dot'
  return `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${accent};margin-right:8px;vertical-align:middle;"></span>`
}

// ─── Dynamic font loading ─────────────────────────────────────────────────────

function fontLinks(fontUrls: string[]): string {
  const families = [...new Set(fontUrls)].map(u => `family=${u}`).join('&')
  return `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?${families}&display=swap" rel="stylesheet">`
}

// ─── Base CSS ─────────────────────────────────────────────────────────────────

function baseCSS(bg: string, fg: string, ts: ResolvedStyles, theme: ThemeSpec = DEFAULT_THEME) {
  const titleColor   = ts.title.isAuto      ? '' : `color:${ts.title.color};`
  const subheadColor = ts.subheading.isAuto ? '' : `color:${ts.subheading.color};`
  const bodyColor    = ts.body.isAuto       ? '' : `color:${ts.body.color};`
  const footerColor  = ts.footer.isAuto     ? '' : `color:${ts.footer.color};`

  return `
    *{margin:0;padding:0;box-sizing:border-box}
    html,body{width:1080px;height:1350px;background:${bg};color:${fg};
      font-family:${ts.body.fontCss};overflow:hidden;position:relative}
    .slide{width:1080px;height:1350px;padding:${theme.slidePadding};
      display:flex;flex-direction:column;position:relative;z-index:1}
    .topbar{display:flex;justify-content:space-between;align-items:center;
      font-family:${ts.footer.fontCss};font-size:${ts.footer.size}px;
      font-weight:500;letter-spacing:.03em;opacity:.5;margin-bottom:56px;${footerColor}}
    .slide-header{display:flex;align-items:flex-start;gap:24px;margin-bottom:40px}
    .big-num{font-family:${theme.accentFont};font-weight:900;
      font-size:190px;line-height:.82;letter-spacing:-.03em;flex-shrink:0}
    .title-block{display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:4px}
    .eyebrow{font-family:${ts.subheading.fontCss};font-size:${ts.subheading.size}px;
      font-weight:500;letter-spacing:.18em;text-transform:uppercase;
      opacity:${ts.subheading.isAuto ? '.4' : '1'};margin-bottom:10px;${subheadColor}}
    .main-title{font-family:${ts.title.fontCss};font-weight:900;
      font-size:${ts.title.size}px;line-height:.9;text-transform:uppercase;
      letter-spacing:-.015em;${titleColor}}
    .body-copy{font-family:${ts.body.fontCss};font-size:${ts.body.size}px;
      font-weight:400;line-height:1.55;
      opacity:${ts.body.isAuto ? '.85' : '1'};max-width:820px;${bodyColor}}
    .body-copy em{font-style:italic;opacity:1}
    .divider{width:100%;border:none;border-top:2px solid currentColor;opacity:.12}
    .spacer{flex:1}
    .ghost-num{
      position:absolute;right:-20px;bottom:-60px;z-index:0;
      font-family:${theme.accentFont};font-weight:900;
      font-size:${theme.ghostNumSize}px;line-height:1;letter-spacing:-.05em;
      color:currentColor;opacity:${theme.ghostNumOpacity};pointer-events:none;user-select:none;
    }
  `
}

// ─── Brand logo watermark (content brand — bottom right) ─────────────────────

function logoWatermark(logoBase64: string | null, theme: ThemeSpec = DEFAULT_THEME): string {
  if (!logoBase64) return ''
  return `<img src="${logoBase64}" style="
    position:absolute;bottom:52px;right:56px;z-index:0;
    width:200px;height:200px;object-fit:contain;
    filter:invert(1);opacity:${theme.watermarkOpacity};pointer-events:none;"/>`
}

// ─── Third-party brand badge (tool featured on slide) ────────────────────────

function brandBadge(brand: BrandInfo, toolLogoUri: string | null, fg: string, accent: string): string {
  const logoImg = toolLogoUri
    ? `<img src="${toolLogoUri}" style="width:56px;height:56px;object-fit:contain;" />`
    : `<div style="width:56px;height:56px;border-radius:8px;background:${accent};opacity:.3;"></div>`

  return `
  <div style="display:flex;align-items:center;gap:20px;margin-top:40px;padding:24px 28px;
    background:rgba(255,255,255,0.08);
    border-radius:20px;border:1.5px solid rgba(255,255,255,0.1);
    max-width:520px;">
    <div style="
      width:72px;height:72px;border-radius:16px;
      background:rgba(255,255,255,0.14);
      display:flex;align-items:center;justify-content:center;
      overflow:hidden;flex-shrink:0;">
      ${logoImg}
    </div>
    <div>
      <div style="font-family:'Barlow',sans-serif;font-size:15px;font-weight:600;
        letter-spacing:.14em;text-transform:uppercase;opacity:.4;margin-bottom:6px;">
        FEATURED TOOL
      </div>
      <div style="font-family:'Barlow Condensed',sans-serif;font-weight:800;
        font-size:48px;line-height:1;letter-spacing:-.01em;color:${accent};">
        ${brand.label}
      </div>
    </div>
  </div>`
}

// ─── SVG decorative accents ───────────────────────────────────────────────────

const SVG_ACCENTS = [
  `<svg width="180" height="180" viewBox="0 0 160 160" fill="none">
    <path d="M20 80 H140 M100 40 L140 80 L100 120" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  `<svg width="180" height="180" viewBox="0 0 160 160" fill="none">
    <path d="M80 10 L92 68 L150 80 L92 92 L80 150 L68 92 L10 80 L68 68 Z" stroke="currentColor" stroke-width="6" fill="none" stroke-linejoin="round"/>
  </svg>`,
  `<svg width="180" height="180" viewBox="0 0 160 160" fill="none">
    <circle cx="80" cy="80" r="64" stroke="currentColor" stroke-width="6"/>
    <path d="M80 20 V140 M20 80 H140" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>
  </svg>`,
  `<svg width="220" height="130" viewBox="0 0 200 120" fill="none">
    <path d="M0 20 H200 M0 60 H200 M0 100 H200" stroke="currentColor" stroke-width="6" stroke-linecap="round" opacity=".6"/>
  </svg>`,
]

// DEFAULT_THEME — initialised here so decorativeElements can reference SVG_ACCENTS
DEFAULT_THEME = {
  accentFont:          "'Barlow Condensed', sans-serif",
  contrastFont:        "'Playfair Display', serif",
  slidePadding:        '56px 64px 56px',
  ghostNumOpacity:     0.04,
  ghostNumSize:        560,
  decorativeElements:  SVG_ACCENTS,
  decorativeOpacity:   0.1,
  watermarkOpacity:    0.1,
  topbarStyle:         'dot',
}

// ─── Theme: Editorial ─────────────────────────────────────────────────────────
// High contrast typographic theme. No SVG accents — hairline rule only.
// Playfair Display throughout; extra top padding for editorial breathing room.
// Ghost number suppressed (opacity 0). Watermark almost invisible.

export const THEME_EDITORIAL: ThemeSpec = {
  accentFont:          "'Playfair Display', serif",
  contrastFont:        "'Playfair Display', serif",
  slidePadding:        '88px 80px',
  ghostNumOpacity:     0,
  ghostNumSize:        560,
  decorativeElements:  ['<div style="width:120px;height:1.5px;background:currentColor;display:block;"></div>'],
  decorativeOpacity:   0.5,
  watermarkOpacity:    0.06,
  topbarStyle:         'line',
}

// ─── Theme registry ───────────────────────────────────────────────────────────

export const THEMES: Record<string, ThemeSpec> = {
  default:    DEFAULT_THEME,
  editorial:  THEME_EDITORIAL,
}

// ─── Dynamic font sizing ──────────────────────────────────────────────────────

function bodyFontSize(copy: string): number {
  const len = copy.length
  if (len <= 60)  return 64
  if (len <= 100) return 56
  if (len <= 150) return 48
  if (len <= 210) return 40
  if (len <= 270) return 34
  return 30
}

// Title: shorter = bigger. big-num takes ~190px on left; ~738px available for title.
function titleFontSize(title: string): number {
  const len = title.replace(/\*/g, '').length
  if (len <= 20) return 120
  if (len <= 28) return 100
  if (len <= 38) return 84
  if (len <= 50) return 72
  return 60
}

// ─── Mini slide preview strip (hook only) ────────────────────────────────────

interface MiniSlide { slideNum: string; type: string; title: string; copySnippet: string; bg: string; fg: string }

// ─── HOOK slide ───────────────────────────────────────────────────────────────

function hookHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  followingSlides: MiniSlide[],
  palette: Palette,
  topicCategory?: string,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = palette.surfaceA
  const fg = palette.ink
  const accent = palette.accent
  const parsedTitle = renderTitle(title, accent, theme)
  const ts = resolveStyles(brand.brandStyle, fg)

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}.big-num{color:${accent}}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · HOOK</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:56px;">
      <div class="slide-header" style="margin-bottom:0;">
        <div class="big-num">${num}</div>
        <div class="title-block">
          <div class="eyebrow">${topicCategory ? topicCategory.toUpperCase() : brand.brandName.toUpperCase()} · ${brand.brandName.toUpperCase()}</div>
          <div class="main-title" style="font-size:${titleFontSize(title)}px;">${parsedTitle}</div>
        </div>
      </div>
      <div class="body-copy">${copy}</div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── CONTENT slide ────────────────────────────────────────────────────────────

function contentHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  accentIdx: number,
  toolLogoUri: string | null,
  toolBrand: BrandInfo | null,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const parsedTitle = renderTitle(title, accent, theme)

  const decorEl = theme.decorativeElements[accentIdx % theme.decorativeElements.length]
  const visual = toolBrand
    ? brandBadge(toolBrand, toolLogoUri, fg, accent)
    : `<div style="margin-top:48px;opacity:${theme.decorativeOpacity};">${decorEl}</div>`

  const ts = resolveStyles(brand.brandStyle, fg)
  const dynSize = bodyFontSize(copy)

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}.big-num{color:${accent}}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · FEATURE</span>
    </div>
    <div class="slide-header">
      <div class="big-num">${num}</div>
      <div class="title-block">
        <div class="eyebrow">KEY INSIGHT</div>
        <div class="main-title" style="font-size:${titleFontSize(title)}px;">${parsedTitle}</div>
      </div>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;">
      <div style="flex:1;display:flex;flex-direction:column;justify-content:center;">
        <div class="body-copy" style="font-size:${dynSize}px;line-height:1.35;">${copy}</div>
      </div>
      ${visual}
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── CTA slide ────────────────────────────────────────────────────────────────

function ctaHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = palette.surfaceB
  const fg = palette.ink
  const accent = palette.accent
  const parsedTitle = renderTitle(title, accent, theme)
  const ts = resolveStyles(brand.brandStyle, fg)

  const logoWm = brand.logoBase64 ? `
    <img src="${brand.logoBase64}" style="
      position:absolute;bottom:56px;right:60px;z-index:0;
      width:220px;height:220px;object-fit:contain;
      filter:invert(1);opacity:${theme.watermarkOpacity};
      pointer-events:none;
    "/>` : ''

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    html,body{width:1080px;height:1350px;background:${bg};color:${fg};
      font-family:${ts.body.fontCss};overflow:hidden;position:relative}
    .slide{width:1080px;height:1350px;padding:${theme.slidePadding};
      display:flex;flex-direction:column;position:relative;z-index:1}
    .topbar{display:flex;justify-content:space-between;align-items:center;
      font-family:${ts.footer.fontCss};font-size:${ts.footer.size}px;
      font-weight:500;letter-spacing:.03em;opacity:.4;margin-bottom:28px;
      ${ts.footer.isAuto ? '' : `color:${ts.footer.color};`}}
    .eyebrow{font-family:${ts.subheading.fontCss};font-size:${ts.subheading.size}px;
      font-weight:500;letter-spacing:.15em;text-transform:uppercase;
      opacity:.3;margin-bottom:20px;
      ${ts.subheading.isAuto ? '' : `color:${ts.subheading.color};`}}
    .wrap-headline{font-family:${ts.title.fontCss};font-weight:900;
      font-size:168px;line-height:.87;text-transform:uppercase;
      letter-spacing:-.025em;margin-bottom:36px;
      ${ts.title.isAuto ? '' : `color:${ts.title.color};`}}
    .divider{width:100%;border:none;border-top:2px solid ${fg};opacity:.12;margin-bottom:36px}
    .handle-line{font-family:${theme.accentFont};font-size:64px;
      font-weight:700;letter-spacing:-.01em;opacity:.9;margin-bottom:28px}
    .at-sign{color:${accent}}
    .cta-copy{font-family:${ts.body.fontCss};font-size:${ts.body.size}px;
      font-weight:400;line-height:1.5;
      opacity:${ts.body.isAuto ? '.6' : '1'};max-width:780px;margin-bottom:36px;
      ${ts.body.isAuto ? '' : `color:${ts.body.color};`}}
    .follow-btn{display:inline-block;align-self:flex-start;background:${accent};color:${bg};
      padding:18px 48px;font-size:21px;
      font-weight:600;letter-spacing:.08em;text-transform:uppercase;border-radius:6px}
    .deco-star{position:absolute;top:48px;right:60px;z-index:0;
      font-family:${theme.accentFont};font-size:120px;font-weight:900;
      color:${accent};opacity:.9;line-height:1;pointer-events:none}
    .ghost-num{position:absolute;right:-20px;bottom:-60px;z-index:0;
      font-family:${theme.accentFont};font-weight:900;font-size:${theme.ghostNumSize}px;
      line-height:1;letter-spacing:-.05em;color:${fg};opacity:.035;pointer-events:none}
  </style></head><body>
  <div class="ghost-num">${num}</div>
  <div class="deco-star">✳</div>
  ${logoWm}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span style="padding-right:140px;">N° ${num} / ${total} · WRAP</span>
    </div>
    <div class="eyebrow">SAVE · SHARE · FOLLOW</div>
    <div class="wrap-headline">${parsedTitle}</div>
    <div class="divider"></div>
    <div class="handle-line"><span class="at-sign">@</span> ${brand.handle}</div>
    <div class="cta-copy">${copy}</div>
    <div class="follow-btn">FOLLOW →</div>
  </div>
  </body></html>`
}

// ─── Puppeteer browser singleton ──────────────────────────────────────────────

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

export async function closeBrowser() {
  if (browserInstance) {
    await browserInstance.close()
    browserInstance = null
  }
}

// ─── NUMBER-LED slide ─────────────────────────────────────────────────────────
// Giant list-item numeral dominates the top half; title + body fill the lower
// half. Pure typography — no image. Same brand frame as content slides.

function numberLedHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const parsedTitle = renderTitle(title, accent, theme)
  const ts = resolveStyles(brand.brandStyle, fg)
  const dynSize = bodyFontSize(copy)
  // 1-based list-item number (slide 2 = item 01, slide 3 = item 02, …)
  const listNum = String(contentIndex + 1).padStart(2, '0')

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}
    .list-num{
      font-family:${theme.accentFont};font-weight:900;
      font-size:360px;line-height:.82;letter-spacing:-.04em;
      color:${accent};flex-shrink:0;
    }
    .num-title{
      font-family:${ts.title.fontCss};font-weight:900;
      font-size:${ts.title.size}px;line-height:.9;
      text-transform:uppercase;letter-spacing:-.015em;
      ${ts.title.isAuto ? '' : `color:${ts.title.color};`}
    }
  </style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · FEATURE</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;justify-content:space-between;">
      <div class="list-num">${listNum}</div>
      <div style="display:flex;flex-direction:column;gap:24px;">
        <div class="num-title">${parsedTitle}</div>
        <div class="body-copy" style="font-size:${dynSize}px;line-height:1.35;">${copy}</div>
      </div>
    </div>
    <hr class="divider" style="margin-top:32px;"/>
  </div>
  </body></html>`
}

// ─── STAT-BLOCK slide ─────────────────────────────────────────────────────────
// Big figure from slide.title dominates; slide.copy is the caption/source line.
// Pure typography, no image. Same brand frame as content slides.

function statBlockHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const ts = resolveStyles(brand.brandStyle, fg)
  const statCaptionSize = Math.max(bodyFontSize(copy), 40)

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}
    .stat-figure{
      font-family:${theme.accentFont};font-weight:900;
      font-size:240px;line-height:.85;letter-spacing:-.04em;
      color:${accent};word-break:break-word;
    }
    .stat-caption{
      font-family:${ts.body.fontCss};font-size:${statCaptionSize}px;
      font-weight:400;line-height:1.45;
      opacity:${ts.body.isAuto ? '.85' : '1'};
      ${ts.body.isAuto ? '' : `color:${ts.body.color};`}
      max-width:840px;margin-top:32px;
    }
  </style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · STAT</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;">
      <div class="stat-figure">${renderTitle(title, accent, theme)}</div>
      <div class="stat-caption">${copy}</div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── ANNOTATED-SCREENSHOT slide ───────────────────────────────────────────────
// Framed inner panel; image object-fit:contain (never crops). Falls back to
// contentHTML when imageUrl is absent. Every other function stays unchanged.

function annotatedScreenshotHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  accentIdx: number,
  imageUrl: string,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const parsedTitle = renderTitle(title, accent, theme)
  const ts = resolveStyles(brand.brandStyle, fg)
  const dynSize = Math.min(bodyFontSize(copy), 36) // cap size — image needs room

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}.big-num{color:${accent}}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · FEATURE</span>
    </div>
    <div class="slide-header">
      <div class="big-num">${num}</div>
      <div class="title-block">
        <div class="eyebrow">KEY INSIGHT</div>
        <div class="main-title" style="font-size:${titleFontSize(title)}px;">${parsedTitle}</div>
      </div>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;gap:20px;overflow:hidden;">
      <div class="body-copy" style="font-size:${dynSize}px;line-height:1.35;flex-shrink:0;">${copy}</div>
      <div style="
        flex:1;min-height:0;
        border-radius:16px;
        background:rgba(255,255,255,0.06);
        border:1.5px solid rgba(255,255,255,0.14);
        padding:12px;
        display:flex;align-items:center;justify-content:center;
        overflow:hidden;
      ">
        <img src="${imageUrl}" style="
          max-width:100%;max-height:100%;
          object-fit:contain;
          border-radius:8px;
          display:block;
        " />
      </div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── COMPARISON-COLUMNS slide ─────────────────────────────────────────────────
// Two side-by-side columns separated by a VS rule. Derives left/right halves
// from existing title + copy by splitting at the first sentence boundary.
// Graceful degradation: if no clean split found, renders as full-width content.

function comparisonColumnsHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const ts = resolveStyles(brand.brandStyle, fg)

  // Split title at first sentence boundary (". " / "! " / "? ")
  const titleMatch = title.match(/^(.+?[.!?])\s+(.+)$/)
  const rawLeft  = titleMatch ? titleMatch[1] : title
  const rawRight = titleMatch ? titleMatch[2] : ''

  // Split copy at first sentence boundary
  const copyMatch = copy.match(/^(.+?[.!?])\s+(.+)$/)
  const leftCopy  = copyMatch ? copyMatch[1] : copy
  const rightCopy = copyMatch ? copyMatch[2] : ''

  const hasRightSide = rawRight.length > 0 || rightCopy.length > 0

  // ── Graceful degradation: no clean split → readable full-width ────────────
  if (!hasRightSide) {
    const parsedTitle = renderTitle(title, accent, theme)
    const dynSize = bodyFontSize(copy)
    return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}.big-num{color:${accent}}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · VS</span>
    </div>
    <div class="slide-header">
      <div class="big-num">${num}</div>
      <div class="title-block">
        <div class="eyebrow">COMPARISON</div>
        <div class="main-title" style="font-size:${titleFontSize(title)}px;">${parsedTitle}</div>
      </div>
    </div>
    <div class="body-copy" style="font-size:${dynSize}px;line-height:1.35;">${copy}</div>
    <div class="spacer"></div>
    <hr class="divider"/>
  </div>
  </body></html>`
  }

  // ── Two-column layout ─────────────────────────────────────────────────────
  const leftTitleHtml  = renderTitle(rawLeft, accent, theme)
  const rightTitleHtml = renderTitle(rawRight, accent, theme)

  // Column labels: first alphabetic word of each title fragment
  const leftLabel  = rawLeft.replace(/[^A-Za-z\s]/g, '').trim().split(/\s+/)[0].toUpperCase()
  const rightLabel = rawRight.replace(/\*/g, '').replace(/[^A-Za-z\s]/g, '').trim().split(/\s+/)[0].toUpperCase()

  const colTitleSize = Math.min(ts.title.size, 96)
  const colCopySize  = Math.min(ts.body.size, 30)

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}
    .col-label{
      font-family:${ts.subheading.fontCss};font-size:14px;
      font-weight:600;letter-spacing:.16em;text-transform:uppercase;
      opacity:.4;margin-bottom:18px;
      ${ts.subheading.isAuto ? '' : `color:${ts.subheading.color};`}
    }
    .col-title{
      font-family:${ts.title.fontCss};font-weight:900;
      font-size:${colTitleSize}px;line-height:.9;
      text-transform:uppercase;letter-spacing:-.02em;
      margin-bottom:24px;
      ${ts.title.isAuto ? '' : `color:${ts.title.color};`}
    }
    .col-copy{
      font-family:${ts.body.fontCss};font-size:${colCopySize}px;
      font-weight:400;line-height:1.5;
      opacity:${ts.body.isAuto ? '.8' : '1'};
      ${ts.body.isAuto ? '' : `color:${ts.body.color};`}
    }
  </style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · VS</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;padding-top:48px;">
      <div style="flex:1;display:flex;align-items:stretch;position:relative;gap:0;">
        <!-- Left column — content top-anchored, divider stretches to full height -->
        <div style="flex:1;padding-right:52px;display:flex;flex-direction:column;padding-top:8px;">
          <div class="col-label">${leftLabel}</div>
          <div class="col-title">${leftTitleHtml}</div>
          <div class="col-copy">${leftCopy}</div>
        </div>
        <!-- Thin vertical rule runs full body height -->
        <div style="width:2px;background:${fg};opacity:.12;flex-shrink:0;"></div>
        <!-- VS badge — pinned near the title block (~30% from top of row) -->
        <div style="
          position:absolute;left:50%;top:22%;
          transform:translate(-50%,-50%);
          font-family:${theme.accentFont};font-weight:900;
          font-size:22px;letter-spacing:.1em;
          background:${bg};color:${accent};
          padding:10px 6px;line-height:1;
        ">VS</div>
        <!-- Right column -->
        <div style="flex:1;padding-left:52px;display:flex;flex-direction:column;padding-top:8px;">
          <div class="col-label">${rightLabel}</div>
          <div class="col-title">${rightTitleHtml}</div>
          <div class="col-copy">${rightCopy}</div>
        </div>
      </div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── FULL-BLEED-TEXT slide ────────────────────────────────────────────────────
// Type is the entire visual. Giant centered headline + copy, no number badge.
// Stripped-back — maximum typographic impact.

function fullBleedTextHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const ts = resolveStyles(brand.brandStyle, fg)
  const parsedTitle = renderTitle(title, accent, theme)
  const titleSize = Math.min(ts.title.size * 1.4, 140)
  const dynBodySize = Math.max(bodyFontSize(copy), 42)

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · FEATURE</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;justify-content:flex-start;padding-top:80px;gap:40px;">
      <div style="
        font-family:${ts.title.fontCss};font-weight:900;
        font-size:${titleSize}px;line-height:.88;
        text-transform:uppercase;letter-spacing:-.025em;
        ${ts.title.isAuto ? '' : `color:${ts.title.color};`}
      ">${parsedTitle}</div>
      <div style="
        font-family:${ts.body.fontCss};font-size:${dynBodySize}px;font-weight:400;
        line-height:1.45;max-width:860px;
        opacity:${ts.body.isAuto ? '.75' : '1'};
        ${ts.body.isAuto ? '' : `color:${ts.body.color};`}
      ">${copy}</div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── QUOTE-CARD slide ─────────────────────────────────────────────────────────
// Oversized open-quote glyph as visual anchor. Centered single statement.
// Best for bold claims, pulled insights, or audience provocations.

function quoteCardHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const ts = resolveStyles(brand.brandStyle, fg)
  const parsedTitle = renderTitle(title, accent, theme)
  const quoteSize = Math.min(ts.title.size * 1.2, 110)
  const quoteCopySize = Math.max(bodyFontSize(copy), 36)

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · QUOTE</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:0 8px;">
      <div style="display:flex;gap:14px;margin-bottom:44px;">
        <div style="width:16px;height:72px;background:${accent};opacity:.55;border-radius:4px;"></div>
        <div style="width:16px;height:72px;background:${accent};opacity:.55;border-radius:4px;"></div>
      </div>
      <div style="
        font-family:${ts.title.fontCss};font-weight:900;
        font-size:${quoteSize}px;line-height:.92;
        letter-spacing:-.02em;
        ${ts.title.isAuto ? '' : `color:${ts.title.color};`}
        margin-bottom:48px;
      ">${parsedTitle}</div>
      <div style="
        font-family:${ts.body.fontCss};font-size:${quoteCopySize}px;font-weight:400;
        line-height:1.45;max-width:820px;
        opacity:${ts.body.isAuto ? '.7' : '1'};
        ${ts.body.isAuto ? '' : `color:${ts.body.color};`}
      ">${copy}</div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── CHECKLIST slide ──────────────────────────────────────────────────────────
// Title at top, copy split into ≤5 bullet lines separated by newlines or " · ".
// Each item gets an accent square bullet. Vertical rhythm, scan-friendly.

function checklistHTML(
  title: string, copy: string,
  num: string, total: string,
  brand: BrandContext,
  contentIndex: number,
  palette: Palette,
  theme: ThemeSpec = DEFAULT_THEME,
): string {
  const bg = getBg('content', contentIndex, palette)
  const fg = palette.ink
  const accent = palette.accent
  const ts = resolveStyles(brand.brandStyle, fg)
  const parsedTitle = renderTitle(title, accent, theme)

  // Split copy into bullets — try newline, then " · ", then ". "
  const rawItems = copy.includes('\n')
    ? copy.split('\n').map(l => l.trim()).filter(Boolean)
    : copy.includes(' · ')
      ? copy.split(' · ').map(l => l.trim()).filter(Boolean)
      : copy.split(/(?<=\.)\s+/).map(l => l.trim()).filter(Boolean)

  const items = rawItems.slice(0, 5)
  const itemSize = items.length <= 2 ? 54 : items.length === 3 ? 44 : items.length === 4 ? 36 : 30

  const bullets = items.map(item => `
    <div style="display:flex;align-items:flex-start;gap:24px;padding:20px 0;
      border-bottom:1.5px solid ${fg};border-bottom-color:${fg};opacity-children:.9;">
      <div style="
        width:20px;height:20px;background:${accent};flex-shrink:0;
        margin-top:${Math.round(itemSize * 0.18)}px;border-radius:3px;
      "></div>
      <div style="
        font-family:${ts.body.fontCss};font-size:${itemSize}px;
        font-weight:500;line-height:1.3;flex:1;
        ${ts.body.isAuto ? '' : `color:${ts.body.color};`}
      ">${item}</div>
    </div>`).join('')

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${fontLinks(collectFontUrls(brand.brandStyle))}
  <style>${baseCSS(bg, fg, ts, theme)}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brand.logoBase64, theme)}
  <div class="slide">
    <div class="topbar">
      <span>${topbarIndicator(theme, accent)}@${brand.handle}</span>
      <span>N° ${num} / ${total} · FEATURE</span>
    </div>
    <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:40px;">
      <div style="
        font-family:${ts.title.fontCss};font-weight:900;
        font-size:${ts.title.size}px;line-height:.9;
        text-transform:uppercase;letter-spacing:-.015em;
        ${ts.title.isAuto ? '' : `color:${ts.title.color};`}
      ">${parsedTitle}</div>
      <div>
        <div style="border-top:1.5px solid ${fg};opacity:.15;"></div>
        ${bullets}
      </div>
    </div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface SlideInput {
  id: number
  type: 'hook' | 'content' | 'cta'
  title: string
  copy: string
  layout?: string    // optional — only set when templateSpec is present
  imageUrl?: string  // optional — only set for annotated-screenshot layout
  eyebrow?: string   // optional — topic category label for hook slide
}

export async function renderSlide(
  slide: SlideInput,
  slideNum: number,
  totalSlides: number,
  brand: BrandContext,
  allSlides: SlideInput[] = [],
  jobId = '',
  theme: ThemeSpec = DEFAULT_THEME,
): Promise<Buffer> {
  const num   = slideNum.toString().padStart(2, '0')
  const total = totalSlides.toString().padStart(2, '0')
  const contentIndex = slideNum - 2
  // Seed = jobId + hook slide title — different topic → different palette,
  // same job re-render → same palette (consistent within a deck).
  const hookTitle = allSlides.find(s => s.type === 'hook')?.title ?? ''
  const palette = selectPalette(jobId + hookTitle)

  // Build mini preview data for hook slide
  const followingSlides: MiniSlide[] = allSlides
    .filter(s => s.type !== 'hook')
    .slice(0, 4)
    .map((s, i) => {
      const bg = s.type === 'cta' ? palette.surfaceB : (i % 2 === 0 ? palette.surfaceA : palette.surfaceB)
      const fg = palette.ink
      const sNum = (allSlides.indexOf(s) + 1).toString().padStart(2, '0')
      const copySnippet = s.copy.length > 90 ? s.copy.slice(0, 90).replace(/\s\S+$/, '') + '…' : s.copy
      return { slideNum: sNum, type: s.type, title: s.title, copySnippet, bg, fg }
    })

  let html: string

  // Layout-specific dispatch (only when templateSpec supplies a layout and imageUrl).
  // All other layouts — and all slides without a layout — fall through to the
  // type-based dispatch below, which is byte-identical to the pre-Phase-2 behaviour.
  if (slide.layout === 'number-led') {
    html = numberLedHTML(slide.title, slide.copy, num, total, brand, contentIndex, palette, theme)
  } else if (slide.layout === 'stat-block') {
    html = statBlockHTML(slide.title, slide.copy, num, total, brand, contentIndex, palette, theme)
  } else if (slide.layout === 'annotated-screenshot' && slide.imageUrl) {
    html = annotatedScreenshotHTML(slide.title, slide.copy, num, total, brand, contentIndex, contentIndex, slide.imageUrl, palette, theme)
  } else if (slide.layout === 'comparison-columns') {
    html = comparisonColumnsHTML(slide.title, slide.copy, num, total, brand, contentIndex, palette, theme)
  } else if (slide.layout === 'full-bleed-text') {
    html = fullBleedTextHTML(slide.title, slide.copy, num, total, brand, contentIndex, palette, theme)
  } else if (slide.layout === 'quote-card') {
    html = quoteCardHTML(slide.title, slide.copy, num, total, brand, contentIndex, palette, theme)
  } else if (slide.layout === 'checklist') {
    html = checklistHTML(slide.title, slide.copy, num, total, brand, contentIndex, palette, theme)
  } else if (slide.type === 'hook') {
    html = hookHTML(slide.title, slide.copy, num, total, brand, followingSlides, palette, slide.eyebrow, theme)
  } else if (slide.type === 'cta') {
    html = ctaHTML(slide.title, slide.copy, num, total, brand, palette, theme)
  } else {
    const toolBrand = await detectBrand(slide.title + ' ' + slide.copy)
    const toolLogoUri = toolBrand ? await fetchLogoBase64(toolBrand.domain) : null
    html = contentHTML(slide.title, slide.copy, num, total, brand, contentIndex, contentIndex, toolLogoUri, toolBrand, palette, theme)
  }

  const browser = await getBrowser()
  const page    = await browser.newPage()

  try {
    await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 })
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 })
    await page.evaluate(() => document.fonts.ready)

    const screenshot = await page.screenshot({
      type: 'png',
      clip: { x: 0, y: 0, width: 1080, height: 1350 },
    })

    return Buffer.from(screenshot)
  } finally {
    await page.close()
  }
}
