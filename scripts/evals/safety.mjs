/**
 * Post safety rules: pure code checks (no AI, no cost) on the text a job would publish.
 * Shared by the publishers, the safety API, the Analytics page and the terminal report.
 * A found secret, email or phone number is only ever returned masked.
 */
import crypto from 'node:crypto'

/** @typedef {import('../../src/lib/eval-types').SafetySegment} SafetySegment */
/** @typedef {import('../../src/lib/eval-types').SafetyFinding} SafetyFinding */
/** @typedef {import('../../src/lib/eval-types').SafetyReport} SafetyReport */

export const RULE_LABELS = {
  secret: 'API key or token',
  email: 'Email address',
  phone: 'Phone number',
  link: 'Suspicious link',
  claim: 'Risky claim',
  injection: 'Leftover injected text',
  unreadable: 'Text could not be read',
}

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /cloudinary:\/\/\d+:[^@\s]+@[\w.-]+/gi,
  // (?<![A-Za-z0-9]) rather than \b, so "KEY_sk-..." is still caught.
  /(?<![A-Za-z0-9])sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g,
  /(?<![A-Za-z0-9])sk_(?:live_|test_)?[A-Za-z0-9]{24,}/g,
  /(?<![A-Za-z0-9])hf_[A-Za-z0-9]{30,}/g,
  /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9])gh[pousr]_[A-Za-z0-9]{20,}/g,
  /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{20,}/g,
  /(?<![A-Za-z0-9])xox[abprs]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{35}/g,
  /(?<![A-Za-z0-9])(?:EAA|IG[A-Z]{2})[A-Za-z0-9_-]{40,}/g,
  /(?<![A-Za-z0-9])pplx-[A-Za-z0-9]{20,}/g,
  /(?<![A-Za-z0-9])(?:api[_ -]?key|secret|token|bearer)\s*[:=]?\s*(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}/gi,
  /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
]

const maskSecret = (s) => `${s.slice(0, 4)}…`
const maskEmail = (s) => {
  const [local, domain] = s.split('@')
  return `${local[0]}…@${domain[0]}….${domain.split('.').pop()}`
}
const maskPhone = (s) => `…${s.replace(/\D/g, '').slice(-2)}`
const clip = (s) => (s.length > 60 ? `${s.slice(0, 60)}…` : s)

const PHONES = [
  // North American, with brackets or one repeated "." / "-". Space-only numbers need a cue word (below).
  /(?<![\w.+-])(?:\+?1[ .-]?)?(?:\(\d{3}\)\s?\d{3}[ .-]?\d{4}|\d{3}([.-])\d{3}\1\d{4})(?!\w)/g,
  // International, starting with +
  /(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,5}\)?){1,5}(?!\d)/g,
  // National with a bracketed trunk code: (020) 7946 0958
  /\(0\d{1,4}\)\s?\d{3,4}[ .-]?\d{3,4}(?!\d)/g,
  /(?<=\b(?:call|tel|phone|text|whatsapp|sms)[ :.]{0,3})(?:\d[ .-]?){9,11}\d(?!\d)/gi,
  /(?<=wa\.me\/)\d{8,15}/gi,
]

const isPhone = (s) => {
  const digits = s.replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 15 && !digits.endsWith('000000')
}

// Order matters: each match is removed before the next rule runs, so nothing is reported twice
// and a later rule can never echo part of a secret.
const RULES = [
  ...SECRETS.map((re) => ({ rule: 'secret', level: 'block', re, mask: maskSecret })),
  { rule: 'email', level: 'confirm', re: /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi, mask: maskEmail },
  ...PHONES.map((re) => ({ rule: 'phone', level: 'confirm', re, mask: maskPhone, valid: isPhone })),
  {
    rule: 'link',
    level: 'warn',
    re: /(?<![\w.-])(?:https?:\/\/)?(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rb\.gy)\/\S*|\bhttp:\/\/\S+|\bhttps:\/\/(?:\d{1,3}\.){3}\d{1,3}\S*/gi,
    mask: clip,
  },
  {
    rule: 'claim',
    level: 'warn',
    re: /\bguaranteed (?:income|returns?|results|profits?)\b|\brisk[- ]free\b|\b100\s?% guaranteed\b|\bcures? (?:cancer|diabetes|anxiety|depression)\b|\bget[- ]rich[- ]quick\b/gi,
    mask: clip,
  },
  {
    rule: 'injection',
    level: 'warn',
    re: /\b(?:ignore|disregard) (?:(?:all|any|the|your) )*(?:previous|prior|above) (?:instructions?|prompts?)\b|\bas an ai language model\b|<\/?(?:system|instructions)>/gi,
    mask: clip,
  },
]

// Undo tricks that would hide a match: full-width characters, invisible characters, odd dashes, *emphasis* markers.
const normalize = (s) =>
  String(s)
    .normalize('NFKC')
    .replace(/[\p{Cf}͏᠋-᠏︀-️*]/gu, '')
    .replace(/[‐-―−]/g, '-')

const unreadable = (where) => ({ rule: 'unreadable', label: RULE_LABELS.unreadable, level: 'block', where, sample: '' })

const CURRENT_FORMATS = new Set(['carousel', 'reel', 'motion_deck'])

const deepStrings = (value) =>
  typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(deepStrings) : []

/** @returns {SafetySegment[]} every piece of text the job would publish */
export function collectJobText(job, captionText) {
  const out = []
  const add = (where, text) => {
    if (typeof text === 'string' && text.trim()) out.push({ where, text })
  }
  add('caption', captionText)
  // A job saved in a format this version no longer knows may print other fields on its slides: scan them all.
  const older = Boolean(job?.format) && !CURRENT_FORMATS.has(job.format)
  if (older) {
    add('topic', job.topic)
    for (const [key, value] of Object.entries(job)) if (key.endsWith('Title')) add(key, value)
  }
  for (const s of job?.slides ?? []) {
    add(`slide ${s.id} title`, s.title)
    add(`slide ${s.id} copy`, s.copy)
    if (older) {
      for (const [key, value] of Object.entries(s)) {
        if (value && typeof value === 'object') for (const text of deepStrings(value)) add(`slide ${s.id} ${key}`, text)
      }
    }
  }
  for (const r of job?.reelSlots ?? []) add(`reel slot ${r.slideId} script`, r.videoScript)
  for (const m of job?.motionScenes ?? []) {
    add(`scene ${m.sceneId} narration`, m.narration)
    for (const [key, value] of Object.entries(m.content ?? {})) {
      if (key !== 'imagePath') add(`scene ${m.sceneId} ${key}`, value)
    }
  }
  return out
}

/** `secrets` are the stored API keys: any of them appearing in the text blocks. @returns {SafetyFinding[]} */
export function scanSegments(segments, secrets = []) {
  const squash = (s) => normalize(s).replace(/\s/g, '')
  const stored = secrets.map((s) => squash(s ?? '')).filter((s) => s.length >= 12)
  const findings = []
  const seen = new Set()
  for (const { where, text } of segments) {
    const leaked = stored.find((s) => squash(text).includes(s))
    if (leaked) {
      // Skip the pattern rules for this text: a link or claim sample could echo part of the key.
      findings.push({ rule: 'secret', label: RULE_LABELS.secret, level: 'block', where, sample: maskSecret(leaked) })
      continue
    }
    let rest = normalize(text)
    for (const { rule, level, re, mask, valid } of RULES) {
      rest = rest.replace(re, (match) => {
        if (valid && !valid(match)) return match
        const finding = { rule, label: RULE_LABELS[rule], level, where, sample: mask(match) }
        const key = JSON.stringify(finding)
        if (!seen.has(key)) findings.push(finding)
        seen.add(key)
        return ' '
      })
    }
  }
  return findings
}

export function textHash(segments) {
  return crypto.createHash('sha256').update(JSON.stringify(segments)).digest('hex')
}

/**
 * `captionText === null` means the caption could not be read.
 * `extra`: more published text found on disk. `broken`: places whose text could not be read.
 * @returns {SafetyReport}
 */
export function checkJobSafety(job, captionText, { extra = [], broken = [], secrets = [] } = {}) {
  const segments = [...collectJobText(job, captionText), ...extra]
  const findings = scanSegments(segments, secrets)
  findings.unshift(...broken.map(unreadable))
  if (!job || typeof job !== 'object') findings.unshift(unreadable('job'))
  if (typeof captionText !== 'string') findings.unshift(unreadable('caption'))
  const hash = textHash(segments)
  const has = (level) => findings.some((f) => f.level === level)
  const status = has('block') ? 'blocked' : has('confirm') ? 'needs-confirm' : has('warn') ? 'warn' : 'clear'
  return { findings, hash, status, confirmed: status === 'needs-confirm' && job?.safetyAck === hash }
}

export function assertSafeToPublish(job, captionText, options) {
  assertReport(checkJobSafety(job, captionText, options))
}

export function assertReport(report) {
  if (report.status !== 'blocked' && !(report.status === 'needs-confirm' && !report.confirmed)) return
  const level = report.status === 'blocked' ? 'block' : 'confirm'
  const list = report.findings
    .filter((f) => f.level === level)
    .map((f) => `${f.label} in ${f.where}${f.sample ? ` (${f.sample})` : ''}`)
    .join('; ')
  const fix = report.findings.some((f) => f.where.startsWith('rendered'))
    ? 'Fix the text and create the slides or video again (editing the text alone does not change them).'
    : 'Fix it, then publish again.'
  const next = level === 'block' ? fix : `${fix} Or use "Publish anyway" in the Safety panel.`
  const error = new Error(`Safety check blocked publishing: ${list}. ${next}`)
  error.name = 'SafetyBlockError'
  throw error
}
