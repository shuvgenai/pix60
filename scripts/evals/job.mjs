/**
 * Score one job folder. Shared by the terminal report (run.mjs) and the Analytics page API,
 * so both always show the same numbers.
 */
import fs from 'node:fs'
import path from 'node:path'
import { CHECKS, evaluate } from './checks.mjs'
import { checkJobSafety, collectJobText } from './safety.mjs'

const readText = (file) => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/**
 * Safety report for a job about to publish: its current text plus what was baked into the
 * rendered images and video (an edit does not re-render them).
 */
export function checkJobDir(job, dir, secrets = []) {
  const captionText = readText(path.join(dir, 'caption.txt'))
  const current = new Set(collectJobText(job, captionText).map((s) => s.text))
  const extra = []
  const broken = []
  const readJson = (name) => {
    const file = path.join(dir, ...name.split('/'))
    if (!fs.existsSync(file)) return null
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      broken.push(name)
      return null
    }
  }
  const addRendered = (name, key) => {
    const rendered = readJson(name)
    if (!rendered) return
    if (!Array.isArray(rendered)) return broken.push(name)
    for (const s of collectJobText({ [key]: rendered }, '')) {
      if (!current.has(s.text)) extra.push({ where: `rendered ${s.where}`, text: s.text })
    }
  }
  addRendered('slides/manifest.json', 'slides')
  addRendered('motion/manifest.json', 'motionScenes')
  // The first keyword is printed on the hook slide.
  const keyword = readJson('content.json')?.keywords?.[0]
  if (typeof keyword === 'string' && keyword) extra.push({ where: 'slide eyebrow', text: keyword })
  return checkJobSafety(job, captionText, { extra, broken, secrets })
}

/** Safety report for a job folder, all formats. Null only when there is no job.json. */
export function safetyForJobDir(dir, secrets = []) {
  const jobFile = path.join(dir, 'job.json')
  if (!fs.existsSync(jobFile)) return null
  let job = null
  try {
    job = JSON.parse(fs.readFileSync(jobFile, 'utf8'))
  } catch {
    // unreadable job: reported as a finding
  }
  return checkJobDir(job, dir, secrets)
}

// Only current formats are scored. A job saved in an older format has its own slide and caption shape.
const SCORED_FORMATS = new Set([null, 'carousel', 'reel', 'motion_deck'])

export function jobFormat(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8')).format ?? null
  } catch {
    return null
  }
}

/** Returns { topic, passed, total, failed: [{id, reason}] }, or null when the job cannot be scored. */
export function evaluateJobDir(dir, contentFile = path.join(dir, 'content.json')) {
  if (!fs.existsSync(contentFile) || !SCORED_FORMATS.has(jobFormat(dir))) return null
  const total = CHECKS.length
  let content
  try {
    content = JSON.parse(fs.readFileSync(contentFile, 'utf8'))
  } catch (e) {
    return { passed: 0, total, failed: [{ id: 'read', reason: e.message }] }
  }
  try {
    content._finalCaption = fs.readFileSync(path.join(dir, 'caption.txt'), 'utf8')
  } catch {
    // no final caption yet: the hashtag check is skipped for this job
  }
  return { topic: content?.topic, total, ...evaluate(content) }
}

/** Totals across many job scores; null entries (not scorable) are ignored. */
export function summarize(scores) {
  const scored = scores.filter(Boolean)
  const counts = {}
  for (const s of scored) for (const f of s.failed) counts[f.id] = (counts[f.id] ?? 0) + 1
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return {
    scored: scored.length,
    clean: scored.filter((s) => s.failed.length === 0).length,
    topFailure: top ? { id: top[0], count: top[1] } : null,
  }
}
