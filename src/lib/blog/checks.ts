/**
 * Code-based SEO + QA checks for a blog post. No AI: free, instant, repeatable.
 * Pure functions with no imports so the editor (browser) can reuse them later.
 */

export const BANNED_PHRASES = [
  "in today's fast-paced world", 'in conclusion', "it's important to note", 'it is important to note',
  'delve', 'unlock', 'game-changer', 'game changer', 'landscape', 'leverage', 'revolutionize',
  'dive into', 'seamless', 'cutting-edge', 'in the ever-evolving',
]

export interface CheckItem {
  id: string
  label: string
  pass: boolean
  severity: 'error' | 'warn'
  detail?: string
}

export interface PostReport {
  checks: CheckItem[]
  errors: number // failed checks with severity 'error'
  warns: number // failed checks with severity 'warn'
  wordCount: number
  passed: boolean // no failed errors
}

export interface CheckInput {
  title: string
  metaDescription: string
  slug: string
  keyword: string
  bodyMd: string
  coverAlt?: string | null
  targetWords?: number | null
  research?: { live: boolean; facts: { claim: string }[]; sources: { url: string }[]; summary?: string } | null
}

const IMAGE_SLOT_RE = /\[image:[^\]]*\]/gi
const MD_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g

/** Visible words: markdown syntax, URLs and image slots removed. */
export function countWords(md: string): number {
  const text = md
    .replace(IMAGE_SLOT_RE, ' ')
    .replace(MD_LINK_RE, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#>*_`|-]+/g, ' ')
  return (text.match(/\S+/g) ?? []).length
}

const words = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? [])

function normUrl(u: string): string {
  return u.trim().replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase()
}

export function runChecks(input: CheckInput): PostReport {
  const { title, metaDescription, slug, keyword, bodyMd, coverAlt, targetWords, research } = input
  const checks: CheckItem[] = []
  const add = (id: string, label: string, pass: boolean, severity: CheckItem['severity'], detail?: string) =>
    checks.push({ id, label, pass, severity, detail })

  const kw = keyword.trim().toLowerCase()
  const kwTokens = words(kw)
  // Long-tail keywords rarely appear word-for-word in natural prose, so a hit is the exact
  // phrase OR every significant word of it (stop-words ignored) within the same text.
  const STOP = new Set(['a', 'an', 'the', 'for', 'of', 'to', 'in', 'on', 'and', 'or', 'vs', 'is', 'are', 'how', 'with', 'your'])
  const sigTokens = kwTokens.filter(t => !STOP.has(t))
  const hasKw = (text: string) => {
    if (!kw) return false
    const lower = text.toLowerCase()
    if (lower.includes(kw)) return true
    const present = new Set(words(lower))
    return sigTokens.length > 0 && sigTokens.every(t => present.has(t))
  }
  const wc = countWords(bodyMd)

  // ── keyword placement ───────────────────────────────────────────────────
  add('kw-title', 'Keyword in title', hasKw(title), 'error', kw ? undefined : 'No keyword set')
  const first100 = (bodyMd.replace(IMAGE_SLOT_RE, ' ').match(/\S+/g) ?? []).slice(0, 100).join(' ')
  add('kw-intro', 'Keyword in first 100 words', hasKw(first100), 'error')
  const h2s = [...bodyMd.matchAll(/^##\s+(.+)$/gm)].map(m => m[1])
  add('kw-h2', 'Keyword in at least one H2', h2s.some(hasKw), 'warn')
  const slugWords = new Set(words(slug.replace(/-/g, ' ')))
  const slugHits = kwTokens.filter(t => slugWords.has(t)).length
  add('kw-slug', 'Keyword in URL slug', kwTokens.length > 0 && slugHits >= Math.ceil(kwTokens.length / 2), 'warn', `Slug: ${slug || '(empty)'}`)

  // density
  if (kw && wc > 0) {
    const occurrences = bodyMd.toLowerCase().split(kw).length - 1
    const density = (occurrences * kwTokens.length) / wc * 100
    add('kw-density', 'Keyword density 0.2% to 2.5%', density >= 0.2 && density <= 2.5, 'warn', `${density.toFixed(2)}% (${occurrences}x)`)
  }

  // ── title + meta ────────────────────────────────────────────────────────
  add('title-len', 'Title 30 to 65 characters', title.length >= 30 && title.length <= 65, 'warn', `${title.length} characters`)
  add('meta-len', 'Meta description 120 to 165 characters', metaDescription.length >= 120 && metaDescription.length <= 165, 'warn', `${metaDescription.length} characters`)
  add('meta-kw', 'Keyword in meta description', hasKw(metaDescription), 'warn')

  // ── length + structure ──────────────────────────────────────────────────
  if (targetWords && targetWords > 0) {
    const lo = Math.round(targetWords * 0.8)
    const hi = Math.round(targetWords * 1.25)
    add('wordcount', `Length near target (${targetWords} words)`, wc >= lo && wc <= hi, 'warn', `${wc} words (aim ${lo} to ${hi})`)
  }
  add('wordcount-min', 'At least 500 words', wc >= 500, 'error', `${wc} words`)
  add('h2-count', 'At least 3 sections (H2)', h2s.length >= 3, 'error', `${h2s.length} found`)
  add('no-h1', 'No H1 inside the body (title is the H1)', !/^#\s+/m.test(bodyMd), 'error')

  const firstH2 = bodyMd.search(/^##\s+/m)
  const firstH3 = bodyMd.search(/^###\s+/m)
  add('heading-order', 'No H3 before the first H2', firstH3 === -1 || (firstH2 !== -1 && firstH2 < firstH3), 'warn')

  const paragraphs = bodyMd.split(/\n{2,}/).filter(p => !/^\s*(#|>|[-*]\s|\d+\.\s|\||\[image:)/.test(p))
  const longParas = paragraphs.filter(p => countWords(p) > 90).length
  add('para-len', 'No paragraph over 90 words', longParas === 0, 'warn', longParas ? `${longParas} too long` : undefined)

  // FAQ
  const faqIdx = bodyMd.search(/^##\s+(faq|frequently asked)/im)
  if (faqIdx !== -1) {
    const faqQs = (bodyMd.slice(faqIdx).match(/^###\s+/gm) ?? []).length
    add('faq', 'FAQ has at least 3 questions', faqQs >= 3, 'warn', `${faqQs} found`)
  }

  // ── style + brand safety ────────────────────────────────────────────────
  const lower = bodyMd.toLowerCase()
  const banned = BANNED_PHRASES.filter(p => lower.includes(p))
  add('banned', 'No cliché or AI-sounding phrases', banned.length === 0, 'warn', banned.slice(0, 4).join(', ') || undefined)
  const pix = /pix60/i.test(bodyMd) || /pix60/i.test(title) || /pix60/i.test(metaDescription)
  add('no-pix60', 'Platform name not mentioned in the post', !pix, 'error')

  // ── sources + factual safety ────────────────────────────────────────────
  const urls = [...bodyMd.matchAll(MD_LINK_RE)].map(m => m[2])
  add('links', 'At least 2 external source links', urls.length >= 2, 'warn', `${urls.length} found`)

  if (research?.live) {
    const known = new Set(research.sources.map(s => normUrl(s.url)))
    const unknown = urls.filter(u => !known.has(normUrl(u)))
    add('urls-known', 'Every link comes from the research sources', unknown.length === 0, 'error', unknown.slice(0, 3).join(', ') || undefined)

    // Figures (percentages, money, multipliers) must appear somewhere in the research.
    const researchText = [research.summary ?? '', ...research.facts.map(f => f.claim)].join(' ').toLowerCase().replace(/,/g, '')
    const figureRe = /(\$\s?\d[\d.]*\s?(?:[kmb]|million|billion)?|\d[\d.]*\s?%|\d[\d.]*\s?x\b)/gi
    const figures = [...new Set((bodyMd.replace(MD_LINK_RE, '$1').match(figureRe) ?? []).map(f => f.trim().toLowerCase().replace(/,/g, '')))]
    const unverified = figures.filter(f => !researchText.includes(f.replace(/\s+/g, '')) && !researchText.includes(f))
    add('figures', 'Numbers match the research', unverified.length === 0, 'warn', unverified.length ? `Unverified: ${unverified.slice(0, 5).join(', ')}` : undefined)
  } else {
    add('research-live', 'Backed by live research', false, 'warn', 'No live research: check every fact yourself before publishing')
  }

  // ── images ──────────────────────────────────────────────────────────────
  const slots = (bodyMd.match(IMAGE_SLOT_RE) ?? []).length
  if (slots > 0) add('image-slots', 'Image slots filled', false, 'warn', `${slots} image slot${slots > 1 ? 's' : ''} still to fill`)
  add('cover-alt', 'Cover image alt text set', !!coverAlt?.trim(), 'warn')

  const errors = checks.filter(c => !c.pass && c.severity === 'error').length
  const warns = checks.filter(c => !c.pass && c.severity === 'warn').length
  return { checks, errors, warns, wordCount: wc, passed: errors === 0 }
}
