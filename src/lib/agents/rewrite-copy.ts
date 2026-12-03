/**
 * Rewrite Copy Agent — off-path, no pipeline involvement.
 * Reads job.templateSpec + job.scripts[selectedScriptId].slides.
 * Handles two layout-sensitive cases:
 *   stat-block        — reshapes copy so TITLE is a concrete figure extracted from existing copy.
 *   comparison-columns — reshapes title + copy into clean two-sided A-vs-B contrast that the
 *                        renderer's sentence-split will parse as two equal columns.
 * All other slides are returned byte-identical — never touched.
 * If source copy has no extractable figure / no real contrast, slide is skipped unchanged.
 * No stats or contrasts are fabricated.
 */

import { Job, Slide } from '../schemas'
import { callHaiku, extractJSON } from '../claude'

const STAT_BLOCK_SYSTEM = `You are reshaping one Instagram carousel slide to fit a stat-block layout.

Stat-block rule: the TITLE must be a single concrete figure extracted from the existing copy — a number, dollar amount, percentage, multiplier, or time duration that is already present in the text. The COPY becomes a short supporting caption.

Examples:
  title="WATCH IT *WORK.*"  copy="It scanned 46 drafts, checked what was published, tracked progress and artifacts — live, no oversight."
  → {"title": "46 *drafts.*", "copy": "Scanned, tracked, and logged — zero oversight."}

  title="THE *real* ROI MATH."  copy="Companies report 3× faster turnaround and 40% fewer revision cycles."
  → {"title": "3×", "copy": "Faster turnaround. 40% fewer revision cycles."}

Rules:
- Title: the extracted figure only, ≤8 characters. One word may be wrapped in *asterisks* for italic contrast.
- Copy: ≤20 words, supports the figure. No "as mentioned" or filler.
- NEVER invent or fabricate any figure not present in the original copy.
- If NO concrete extractable figure exists in the copy, return exactly: {"skip": true}
- Return ONLY valid JSON — no prose, no code fences.`

const COMPARISON_COLUMNS_SYSTEM = `You are reshaping one Instagram carousel slide to fit a comparison-columns layout.

The layout renders two equal columns separated by a VS divider. The renderer splits title and copy at the FIRST sentence boundary (". " or "! " or "? "). Each half must be short enough to fit on ONE LINE per column.

Output format:
- title: TWO short phrases separated by ". " — left side, then right side. ≤2 words per side (≤12 characters total per side). Right-side phrase in *asterisks* for italic contrast. ALL CAPS. Example: "CHAT. *COWORK.*" or "REPLIES. *DELIVERS.*"
- copy: TWO short sentences separated by ". " — left clause describes side A, right clause describes side B. ≤10 words per sentence. No fluff.

Examples:
  title="CHAT ANSWERS. *COWORK DOES.*"  copy="Chat hands you a reply to copy-paste. Cowork takes the task, runs the steps, delivers finished files."
  → {"title": "CHAT. *COWORK.*", "copy": "Chat gives you text to copy. Cowork runs the work and delivers."}

  title="OLD WAY. *NEW WAY.*"  copy="You write the brief, paste it in, wait for output. You delegate the goal, Cowork executes every step."
  → {"title": "OLD WAY. *NEW WAY.*", "copy": "You paste and wait. Cowork executes every step."}

Rules:
- Both sides must be grounded in the EXISTING copy — do not invent contrast that is not present.
- Title: ALL CAPS, ≤2 words per side, right side in *asterisks*. Separated by ". ".
- Copy: ≤10 words per sentence. Separated by ". ".
- NEVER fabricate a contrast. If the copy has no real two-sided contrast to draw from, return exactly: {"skip": true}
- Return ONLY valid JSON — no prose, no code fences.`

export interface RewriteResult {
  slides: Slide[]
  changed: number[]  // 1-based positions that were rewritten
  skipped: number[]  // 1-based positions that were targeted but had no extractable content
}

export async function runRewriteCopy(job: Job): Promise<RewriteResult> {
  const script = job.scripts?.find(s => s.id === job.selectedScriptId)
  if (!script) throw new Error('[RewriteCopy] No selected script on job')
  if (!job.templateSpec) throw new Error('[RewriteCopy] No templateSpec on job — POST /template-spec first')

  const specByPosition = new Map<number, string>(
    job.templateSpec.slides.map(s => [s.position, s.layout])
  )

  const slides: Slide[] = [...script.slides]
  const changed: number[] = []
  const skipped: number[] = []

  for (let i = 0; i < slides.length; i++) {
    const pos = i + 1
    const layout = specByPosition.get(pos)

    // Only layout-sensitive slides are candidates — everything else passes through untouched
    if (layout !== 'stat-block' && layout !== 'comparison-columns') continue

    const slide = slides[i]
    const systemPrompt = layout === 'stat-block' ? STAT_BLOCK_SYSTEM : COMPARISON_COLUMNS_SYSTEM
    const layoutLabel  = layout === 'stat-block' ? 'stat-block' : 'comparison-columns'

    console.log(`[RewriteCopy] Slide ${pos}: ${layoutLabel} — attempting rewrite`)
    console.log(`[RewriteCopy]   BEFORE title: "${slide.title}"`)
    console.log(`[RewriteCopy]   BEFORE copy:  "${slide.copy}"`)

    const userPrompt = `Rewrite this slide for ${layoutLabel} layout:
title: ${slide.title}
copy: ${slide.copy}`

    const raw = await callHaiku(systemPrompt, userPrompt)

    let result: { title?: string; copy?: string; skip?: boolean }
    try {
      result = extractJSON(raw)
    } catch {
      console.warn(`[RewriteCopy]   Slide ${pos}: JSON parse failed — skipping unchanged`)
      skipped.push(pos)
      continue
    }

    if (result.skip) {
      console.log(`[RewriteCopy]   No extractable figure — slide left unchanged`)
      skipped.push(pos)
      continue
    }

    if (!result.title || !result.copy) {
      console.warn(`[RewriteCopy]   Slide ${pos}: missing title or copy in response — skipping`)
      skipped.push(pos)
      continue
    }

    console.log(`[RewriteCopy]   AFTER  title: "${result.title}"`)
    console.log(`[RewriteCopy]   AFTER  copy:  "${result.copy}"`)
    slides[i] = { ...slide, title: result.title, copy: result.copy }
    changed.push(pos)
  }

  return { slides, changed, skipped }
}
