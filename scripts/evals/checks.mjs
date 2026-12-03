/**
 * Pix60 eval checks, phase 1: pure code rules (no AI, no cost) for a Content-agent output
 * (content.json: { topic, keywords[], slides[{id,type,title,copy}], caption }).
 * Each check returns null when it passes, or a short reason string when it fails.
 */

const wordCount = (s) => (String(s ?? '').trim().match(/\S+/g) ?? []).length

export const LIMITS = {
  minSlides: 5,
  maxSlides: 9,
  maxCopyWords: 35, // brief says ~20 words per slide; allow headroom before failing
  maxTitleWords: 12,
  minKeywords: 3,
  minHashtags: 15, // Caption agent is told to write 20-25; flag clearly short sets
  maxHashtags: 30, // Instagram hard limit
  maxCaptionChars: 2200, // Instagram hard limit
}

export const CHECKS = [
  {
    id: 'structure',
    desc: 'has a topic, slides[] and a caption',
    run: (c) => {
      if (!c || typeof c !== 'object') return 'not an object'
      if (!c.topic) return 'missing topic'
      if (!Array.isArray(c.slides) || c.slides.length === 0) return 'missing slides'
      if (!c.caption || typeof c.caption !== 'string') return 'missing caption'
      return null
    },
  },
  {
    id: 'slide-count',
    desc: `${LIMITS.minSlides}-${LIMITS.maxSlides} slides`,
    run: (c) => {
      const n = c.slides?.length ?? 0
      return n < LIMITS.minSlides || n > LIMITS.maxSlides ? `${n} slides` : null
    },
  },
  {
    id: 'hook-first-cta-last',
    desc: 'first slide is the hook, last slide is the CTA',
    run: (c) => {
      const s = c.slides ?? []
      if (s[0]?.type !== 'hook') return `first slide type is "${s[0]?.type}"`
      if (s[s.length - 1]?.type !== 'cta') return `last slide type is "${s[s.length - 1]?.type}"`
      return null
    },
  },
  {
    id: 'copy-length',
    desc: `each slide copy is at most ${LIMITS.maxCopyWords} words, titles at most ${LIMITS.maxTitleWords}`,
    run: (c) => {
      const bad = []
      for (const s of c.slides ?? []) {
        if (wordCount(s.copy) > LIMITS.maxCopyWords) bad.push(`slide ${s.id} copy ${wordCount(s.copy)}w`)
        if (wordCount(s.title) > LIMITS.maxTitleWords) bad.push(`slide ${s.id} title ${wordCount(s.title)}w`)
      }
      return bad.length ? bad.join(', ') : null
    },
  },
  {
    id: 'no-empty-text',
    desc: 'every slide has a title and copy',
    run: (c) => {
      const bad = (c.slides ?? []).filter((s) => !String(s.title ?? '').trim() || !String(s.copy ?? '').trim())
      return bad.length ? `empty title/copy on slide ${bad.map((s) => s.id).join(', ')}` : null
    },
  },
  {
    id: 'no-platform-name',
    desc: 'the word "Pix60" never appears in slides or caption',
    run: (c) => (/pix60/i.test(JSON.stringify({ s: c.slides, c: c.caption, t: c.topic })) ? 'found "Pix60"' : null),
  },
  {
    id: 'emphasis-markup',
    desc: '*word* emphasis markers are balanced in titles and copy',
    run: (c) => {
      const bad = []
      for (const s of c.slides ?? []) {
        for (const f of ['title', 'copy']) {
          const stars = (String(s[f] ?? '').match(/\*/g) ?? []).length
          if (stars % 2 !== 0) bad.push(`slide ${s.id} ${f}`)
        }
      }
      return bad.length ? `unbalanced * in ${bad.join(', ')}` : null
    },
  },
  {
    id: 'caption-no-markdown',
    desc: 'caption has no markdown (**, headings, backticks, links)',
    run: (c) => {
      const t = c.caption ?? ''
      if (/\*/.test(t)) return 'contains *'
      if (/^#{1,6}\s/m.test(t)) return 'contains a markdown heading'
      if (/`/.test(t)) return 'contains a backtick'
      if (/\[[^\]]+\]\([^)]+\)/.test(t)) return 'contains a markdown link'
      return null
    },
  },
  {
    id: 'caption-length',
    desc: `caption is at most ${LIMITS.maxCaptionChars} characters`,
    run: (c) => ((c.caption ?? '').length > LIMITS.maxCaptionChars ? `${c.caption.length} chars` : null),
  },
  {
    id: 'hashtags',
    desc: `${LIMITS.minHashtags}-${LIMITS.maxHashtags} hashtags in the FINAL caption (caption.txt, written by the Caption agent)`,
    run: (c) => {
      // content.json's caption is only a draft without hashtags. Judge the final caption; skip if there is none yet.
      if (typeof c._finalCaption !== 'string') return null
      const n = (c._finalCaption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length
      return n < LIMITS.minHashtags || n > LIMITS.maxHashtags ? `${n} hashtags` : null
    },
  },
  {
    id: 'keywords',
    desc: `at least ${LIMITS.minKeywords} SEO keywords`,
    run: (c) => ((c.keywords?.length ?? 0) < LIMITS.minKeywords ? `${c.keywords?.length ?? 0} keywords` : null),
  },
]

/** Run every check on one content object. Returns { passed, failed: [{id, reason}] }. */
export function evaluate(content) {
  const failed = []
  let passed = 0
  for (const ch of CHECKS) {
    let reason
    try {
      reason = ch.run(content ?? {})
    } catch (e) {
      reason = `check crashed: ${e.message}`
    }
    if (reason) failed.push({ id: ch.id, reason })
    else passed++
  }
  return { passed, failed }
}
