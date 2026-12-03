// One-shot slide renderer for existing job — run with: node render-slides.mjs
import puppeteer from 'puppeteer'
import fs from 'fs'
import path from 'path'
import https from 'https'

// Load .env.local so ANTHROPIC_API_KEY is available for AI brand detection
try {
  const env = fs.readFileSync('D:/pix60/.env.local', 'utf-8')
  for (const line of env.split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
} catch { /* no .env.local */ }

const jobId = process.argv[2] ?? '2026-06-19'
const JOB_DIR = `D:/pix60/data/jobs/${jobId}`

// Read profile.json for brand context
function readProfile() {
  try {
    return JSON.parse(fs.readFileSync('D:/pix60/data/profile/profile.json', 'utf-8'))
  } catch { return {} }
}
const PROFILE = readProfile()
const HANDLE = (PROFILE.instagramHandle || 'yourbrand').replace(/^@/, '')
const BRAND_NAME = PROFILE.brandName || ''
const ACCENT = PROFILE.accentColor || '#B5421A'

// Load brand logo as base64
function loadBrandLogo() {
  if (!PROFILE.brandLogoPath) return null
  try {
    const buf = fs.readFileSync(path.join('D:/pix60', PROFILE.brandLogoPath))
    const ext = path.extname(PROFILE.brandLogoPath).toLowerCase()
    const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.webp' ? 'image/webp' : 'image/png'
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch { return null }
}

// ─── Palette library ──────────────────────────────────────────────────────────
const PALETTES = [
  { name: 'Ember',       surfaceA: '#C2451E', surfaceB: '#17120F', ink: '#F4EDE4', accent: '#FF8A5C' },
  { name: 'CarbonGold',  surfaceA: '#1E1B17', surfaceB: '#0C0A08', ink: '#F3ECE0', accent: '#E0A422' },
  { name: 'DeepTeal',    surfaceA: '#0E5C57', surfaceB: '#08221F', ink: '#EAF6F2', accent: '#58D7C1' },
  { name: 'RoyalIndigo', surfaceA: '#2E2A6B', surfaceB: '#11102B', ink: '#ECEAFB', accent: '#9385FF' },
  { name: 'CrimsonWine', surfaceA: '#7A1F2B', surfaceB: '#1E0E10', ink: '#F7E8E6', accent: '#FF7B7B' },
  { name: 'ForestMoss',  surfaceA: '#1F4D2E', surfaceB: '#0C1A12', ink: '#EAF3EA', accent: '#74D188' },
  { name: 'Cobalt',      surfaceA: '#163E91', surfaceB: '#0A1226', ink: '#E8EEFB', accent: '#5AA0FF' },
  { name: 'PlumMagenta', surfaceA: '#5C1E5A', surfaceB: '#1A0C1A', ink: '#F6E9F4', accent: '#E579D2' },
]
function selectPalette(id) {
  const hash = [...id].reduce((s, c) => s + c.charCodeAt(0), 0)
  return PALETTES[hash % PALETTES.length]
}
const P = selectPalette(jobId)

// ─── AI-powered brand detection (any product/tool, no hardcoded list) ────────
const _brandCache = new Map()

async function detectBrand(text) {
  const key = text.slice(0, 200)
  if (_brandCache.has(key)) return _brandCache.get(key)

  const apiKey = process.env.ANTHROPIC_API_KEY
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
    const json = await res.json()
    const rawText = (json.content?.[0]?.text ?? 'null').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    const parsed = JSON.parse(rawText)
    _brandCache.set(key, parsed)
    return parsed
  } catch {
    _brandCache.set(key, null)
    return null
  }
}

function fetchLogoBase64(domain) {
  return new Promise(resolve => {
    const url = `https://icons.duckduckgo.com/ip3/${domain}.ico`
    https.get(url, { timeout: 5000 }, res => {
      if (res.statusCode !== 200) { res.resume(); resolve(null); return }
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const ct = res.headers['content-type'] ?? 'image/png'
        resolve(`data:${ct};base64,${Buffer.concat(chunks).toString('base64')}`)
      })
      res.on('error', () => resolve(null))
    }).on('error', () => resolve(null))
  })
}

// ─── Intelligent font sizing ──────────────────────────────────────────────────
// Title: shorter = bigger. Accounts for big-num taking ~190px on the left.
function titleFontSize(title) {
  const len = title.replace(/\*/g, '').length
  if (len <= 20) return 120
  if (len <= 28) return 100
  if (len <= 38) return 84
  if (len <= 50) return 72
  return 60
}

// Body: longer copy = smaller font. Same scale as pipeline renderer.
function bodyFontSize(copy) {
  const len = copy.length
  if (len <= 60)  return 64
  if (len <= 100) return 56
  if (len <= 150) return 48
  if (len <= 210) return 40
  if (len <= 270) return 34
  return 30
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getBg(type, contentIndex) {
  if (type === 'hook') return P.surfaceA
  if (type === 'cta')  return P.surfaceB
  return contentIndex % 2 === 0 ? P.surfaceA : P.surfaceB
}

function renderTitle(title, accent) {
  return title.replace(/\*([^*]+)\*/g, (_, t) =>
    `<span style="font-family:'Playfair Display',serif;font-style:italic;font-weight:700;text-transform:none;color:${accent};">${t}</span>`
  )
}

// ─── Fonts ────────────────────────────────────────────────────────────────────
const FONTS = `
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;700;800;900&family=Playfair+Display:ital,wght@0,400;1,400;1,700&family=Barlow:wght@400;500;600&display=swap" rel="stylesheet">`

// ─── Base CSS ─────────────────────────────────────────────────────────────────
function baseCSS(bg, fg) {
  return `
    *{margin:0;padding:0;box-sizing:border-box}
    html,body{width:1080px;height:1350px;background:${bg};color:${fg};
      font-family:'Barlow',sans-serif;overflow:hidden;position:relative}
    .slide{width:1080px;height:1350px;padding:56px 64px 56px;
      display:flex;flex-direction:column;position:relative;z-index:1}
    .topbar{display:flex;justify-content:space-between;align-items:center;
      font-size:20px;font-weight:500;letter-spacing:.03em;opacity:.5;margin-bottom:56px}
    .slide-header{display:flex;align-items:flex-start;gap:24px;margin-bottom:40px}
    .big-num{font-family:'Barlow Condensed',sans-serif;font-weight:900;
      font-size:190px;line-height:.82;letter-spacing:-.03em;flex-shrink:0}
    .title-block{display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:4px}
    .eyebrow{font-size:18px;font-weight:500;letter-spacing:.18em;
      text-transform:uppercase;opacity:.4;margin-bottom:10px}
    .main-title{font-family:'Barlow Condensed',sans-serif;font-weight:900;
      font-size:84px;line-height:.9;text-transform:uppercase;letter-spacing:-.015em}
    .body-copy{font-size:30px;font-weight:400;line-height:1.55;opacity:.85;max-width:820px}
    .body-copy em{font-style:italic;opacity:1}
    .divider{width:100%;border:none;border-top:2px solid currentColor;opacity:.12}
    .spacer{flex:1}
    .ghost-num{
      position:absolute;right:-20px;bottom:-60px;z-index:0;
      font-family:'Barlow Condensed',sans-serif;font-weight:900;
      font-size:560px;line-height:1;letter-spacing:-.05em;
      color:currentColor;opacity:.04;pointer-events:none;user-select:none;
    }
  `
}

// ─── Brand logo badge ─────────────────────────────────────────────────────────
function brandBadge(brand, logoDataUri, fg, accent) {
  const logoImg = logoDataUri
    ? `<img src="${logoDataUri}" style="width:56px;height:56px;object-fit:contain;" />`
    : `<div style="width:56px;height:56px;border-radius:8px;background:${accent};opacity:.3;"></div>`

  return `
  <div style="display:flex;align-items:center;gap:20px;margin-top:40px;padding:24px 28px;
    background:rgba(0,0,0,0.25);
    border-radius:20px;border:1.5px solid rgba(255,255,255,0.08);
    max-width:520px;">
    <div style="
      width:72px;height:72px;border-radius:16px;
      background:rgba(255,255,255,0.1);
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

// ─── Logo watermark ───────────────────────────────────────────────────────────
function logoWatermark(logoDataUri) {
  if (!logoDataUri) return ''
  return `<img src="${logoDataUri}" style="
    position:absolute;bottom:52px;right:56px;z-index:0;
    width:200px;height:200px;object-fit:contain;
    filter:invert(1);opacity:0.1;pointer-events:none;"/>`
}

// ─── Mini slide preview strip ─────────────────────────────────────────────────
function miniPreviewStrip(minis) {
  const cards = minis.map(m => `
    <div style="
      flex:1;min-width:0;height:260px;border-radius:16px;
      background:${m.bg};overflow:hidden;
      display:flex;flex-direction:column;
      padding:18px 16px;gap:10px;
    ">
      <div style="font-family:'Barlow',sans-serif;font-size:12px;font-weight:700;
        letter-spacing:.12em;text-transform:uppercase;color:${m.fg};opacity:.45;">
        ${m.slideNum} · ${m.type === 'cta' ? 'WRAP' : 'FEATURE'}
      </div>
      <div style="font-family:'Barlow Condensed',sans-serif;font-weight:800;
        font-size:22px;line-height:1.05;text-transform:uppercase;letter-spacing:-.01em;
        color:${m.fg};opacity:.9;overflow:hidden;display:-webkit-box;
        -webkit-line-clamp:3;-webkit-box-orient:vertical;">
        ${m.title}
      </div>
      <div style="font-family:'Barlow',sans-serif;font-size:13px;font-weight:400;
        line-height:1.45;color:${m.fg};opacity:.5;overflow:hidden;display:-webkit-box;
        -webkit-line-clamp:3;-webkit-box-orient:vertical;margin-top:auto;">
        ${m.copySnippet}
      </div>
    </div>`
  ).join('')

  return `
  <div style="margin-top:44px;">
    <div style="font-size:15px;font-weight:600;letter-spacing:.14em;
      text-transform:uppercase;opacity:.35;margin-bottom:14px;">
      IN THIS CAROUSEL
    </div>
    <div style="display:flex;gap:10px;">
      ${cards}
    </div>
  </div>`
}

// ─── Slide HTML builders ──────────────────────────────────────────────────────
function hookHTML(slide, num, total, handle, followingSlides, brandLogoDataUri) {
  const bg = P.surfaceA, fg = P.ink, accent = P.accent
  const parsedTitle = renderTitle(slide.title, accent)
  const titleSize = titleFontSize(slide.title)
  const bodySize  = bodyFontSize(slide.copy)
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${FONTS}
  <style>${baseCSS(bg, fg)}.big-num{color:${accent}}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(brandLogoDataUri)}
  <div class="slide">
    <div class="topbar">
      <span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;
        background:${accent};margin-right:8px;vertical-align:middle;"></span>@${handle}</span>
      <span>N° ${num} / ${total} · HOOK</span>
    </div>
    <div class="slide-header">
      <div class="big-num">${num}</div>
      <div class="title-block">
        <div class="eyebrow">CAROUSEL DESIGN</div>
        <div class="main-title" style="font-size:${titleSize}px;">${parsedTitle}</div>
      </div>
    </div>
    <div class="body-copy" style="font-size:${bodySize}px;line-height:1.4;">${slide.copy}</div>
    ${followingSlides.length > 0 ? miniPreviewStrip(followingSlides) : '<div class="spacer"></div>'}
    <div style="margin-top:28px;"><hr class="divider"/></div>
  </div>
  </body></html>`
}

function contentHTML(slide, num, total, handle, contentIndex, accentIdx, logoDataUri, brand, orbLogoDataUri) {
  const bg = getBg('content', contentIndex)
  const fg = P.ink, accent = P.accent
  const parsedTitle = renderTitle(slide.title, accent)
  const titleSize = titleFontSize(slide.title)
  const bodySize  = bodyFontSize(slide.copy)
  const visual = brand
    ? brandBadge(brand, logoDataUri, fg, accent)
    : `<div style="margin-top:48px;opacity:.1;">${SVG_ACCENTS[accentIdx % SVG_ACCENTS.length]}</div>`

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${FONTS}
  <style>${baseCSS(bg, fg)}.big-num{color:${accent}}</style></head><body>
  <div class="ghost-num">${num}</div>
  ${logoWatermark(orbLogoDataUri)}
  <div class="slide">
    <div class="topbar">
      <span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;
        background:${accent};margin-right:8px;vertical-align:middle;"></span>@${handle}</span>
      <span>N° ${num} / ${total} · FEATURE</span>
    </div>
    <div class="slide-header">
      <div class="big-num">${num}</div>
      <div class="title-block">
        <div class="eyebrow">KEY INSIGHT</div>
        <div class="main-title" style="font-size:${titleSize}px;">${parsedTitle}</div>
      </div>
    </div>
    <div class="body-copy" style="font-size:${bodySize}px;line-height:1.4;">${slide.copy}</div>
    ${visual}
    <div class="spacer"></div>
    <hr class="divider"/>
  </div>
  </body></html>`
}

function ctaHTML(slide, num, total, handle, brandLogoDataUri) {
  const bg = P.surfaceB, fg = P.ink, accent = P.accent
  const parsedTitle = renderTitle(slide.title, accent)

  const logoWatermark = brandLogoDataUri ? `
    <img src="${brandLogoDataUri}" style="
      position:absolute;bottom:56px;right:60px;z-index:0;
      width:220px;height:220px;object-fit:contain;
      filter:invert(1);opacity:0.1;
      pointer-events:none;
    "/>` : ''

  return `<!DOCTYPE html><html><head><meta charset="utf-8">${FONTS}
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    html,body{width:1080px;height:1350px;background:${bg};color:${fg};
      font-family:'Barlow',sans-serif;overflow:hidden;position:relative}
    .slide{width:1080px;height:1350px;padding:56px 64px 56px;
      display:flex;flex-direction:column;position:relative;z-index:1}
    .topbar{display:flex;justify-content:space-between;align-items:center;
      font-size:20px;font-weight:500;letter-spacing:.03em;opacity:.4;margin-bottom:28px}
    .eyebrow{font-size:18px;font-weight:500;letter-spacing:.15em;
      text-transform:uppercase;opacity:.3;margin-bottom:20px}
    .wrap-headline{font-family:'Barlow Condensed',sans-serif;font-weight:900;
      font-size:168px;line-height:.87;text-transform:uppercase;
      letter-spacing:-.025em;margin-bottom:36px}
    .divider{width:100%;border:none;border-top:2px solid ${fg};opacity:.12;margin-bottom:36px}
    .handle-line{font-family:'Barlow Condensed',sans-serif;font-size:64px;
      font-weight:700;letter-spacing:-.01em;opacity:.9;margin-bottom:28px}
    .at-sign{color:${accent}}
    .cta-copy{font-size:26px;font-weight:400;line-height:1.5;opacity:.6;
      max-width:780px;margin-bottom:36px}
    .cta-copy em{font-style:italic;color:${accent};opacity:1}
    .follow-btn{display:inline-block;align-self:flex-start;background:${accent};color:${bg};
      padding:18px 48px;font-family:'Barlow',sans-serif;font-size:21px;
      font-weight:600;letter-spacing:.08em;text-transform:uppercase;border-radius:6px}
    .deco-star{position:absolute;top:48px;right:60px;z-index:0;
      font-family:'Barlow Condensed',sans-serif;font-size:120px;font-weight:900;
      color:${accent};opacity:.9;line-height:1;pointer-events:none}
    .ghost-num{position:absolute;right:-20px;bottom:-60px;z-index:0;
      font-family:'Barlow Condensed',sans-serif;font-weight:900;font-size:560px;
      line-height:1;letter-spacing:-.05em;color:${fg};opacity:.035;pointer-events:none}
  </style></head><body>
  <div class="ghost-num">${num}</div>
  <div class="deco-star">✳</div>
  ${logoWatermark}
  <div class="slide">
    <div class="topbar">
      <span><span style="display:inline-block;width:7px;height:7px;border-radius:50%;
        background:${accent};margin-right:8px;vertical-align:middle;opacity:1"></span>@${handle}</span>
      <span style="padding-right:140px;">N° ${num} / ${total} · WRAP</span>
    </div>
    <div class="eyebrow">SAVE · SHARE · FOLLOW</div>
    <div class="wrap-headline">${parsedTitle}</div>
    <div class="divider"></div>
    <div class="handle-line"><span class="at-sign">@</span> ${handle}</div>
    <div class="cta-copy">${slide.copy}</div>
    <div class="follow-btn">FOLLOW →</div>
  </div>
  </body></html>`
}

// ─── Main ─────────────────────────────────────────────────────────────────────
const slides = JSON.parse(fs.readFileSync(path.join(JOB_DIR, 'slides/manifest.json'), 'utf-8'))
const total = slides.length.toString().padStart(2, '0')

const nonHookSlides = slides.filter(s => s.type !== 'hook')
const followingSlides = nonHookSlides
  .slice(0, 4)
  .map((s, i) => {
    const bg = s.type === 'cta' ? P.surfaceB : (i % 2 === 0 ? P.surfaceA : P.surfaceB)
    const fg = P.ink
    const slideNum = (slides.indexOf(s) + 1).toString().padStart(2, '0')
    const copySnippet = s.copy.length > 90 ? s.copy.slice(0, 90).replace(/\s\S+$/, '') + '…' : s.copy
    return { slideNum, type: s.type, title: s.title, copySnippet, bg, fg }
  })

const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
})

const brandLogo = loadBrandLogo()
console.log(`Brand logo: ${brandLogo ? 'loaded (' + Math.round(brandLogo.length/1024) + 'KB)' : 'not found'}`)

let contentIdx = 0
for (let i = 0; i < slides.length; i++) {
  const slide = slides[i]
  const num = (i + 1).toString().padStart(2, '0')

  let html
  if (slide.type === 'hook') {
    html = hookHTML(slide, num, total, HANDLE, followingSlides, brandLogo)
  } else if (slide.type === 'cta') {
    html = ctaHTML(slide, num, total, HANDLE, brandLogo)
  } else {
    const brand = await detectBrand(slide.title + ' ' + slide.copy)
    const logoDataUri = brand ? await fetchLogoBase64(brand.domain) : null
    if (brand) console.log(`  logo fetch: ${brand.domain} → ${logoDataUri ? 'ok' : 'failed'}`)
    html = contentHTML(slide, num, total, HANDLE, contentIdx, contentIdx, logoDataUri, brand, brandLogo)
    contentIdx++
  }

  const page = await browser.newPage()
  await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 })
  await page.setContent(html, { waitUntil: 'load', timeout: 30000 })
  await page.evaluate(() => document.fonts.ready)

  const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1080, height: 1350 } })
  const outPath = path.join(JOB_DIR, `slides/slide_${num}.png`)
  fs.writeFileSync(outPath, buf)
  await page.close()
  console.log(`✓ slide_${num}.png  (${slide.type})  ${Math.round(buf.length / 1024)}KB`)
}

await browser.close()
console.log('Done.')
