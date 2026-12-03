/**
 * QA Agent — validates brand, copy, slide order, and Instagram constraints using Claude Haiku.
 * Checks that the content brand (from profile) is present and that "Pix60" never leaks into content.
 */

import { Job, QAResult } from '../schemas'
import { callHaiku, extractJSON } from '../claude'
import { writeJob, readProfile } from '../state'
import { loadAgentPrompt } from './load-agent-prompt'
import { MOTION_TEMPLATES, DEFAULT_MOTION_TEMPLATE } from '../motion-templates'
import fs from 'fs'
import { spawn } from 'child_process'

function ffprobeJson(filePath: string): Promise<{ streams: Array<{ codec_type: string; width?: number; height?: number }> }> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath])
    let out = ''
    let err = ''
    proc.stdout.on('data', d => { out += d.toString() })
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => {
      if (code === 0) resolve(JSON.parse(out))
      else reject(new Error(`ffprobe exited ${code}: ${err}`))
    })
  })
}

export async function runQA(job: Job): Promise<Partial<Job>> {
  console.log('[QA] Starting QA agent')

  const profile = readProfile(job.userId)
  const brandName = profile.brandName || profile.name || ''
  const handle = (profile.instagramHandle || '').replace(/^@/, '')

  const selectedScript = job.scripts?.find(s => s.id === job.selectedScriptId)
  const topic = job.topics?.find(t => t.id === job.selectedTopicId)

  if (!selectedScript) {
    throw new Error('[QA] No selected script')
  }

  // ── Structural checks (no LLM) ────────────────────────────────────────────
  const structuralIssues: string[] = []
  const structuralWarnings: string[] = []

  if (job.format === 'motion_deck') {
    // finalVideoPath — must exist on disk and pass a real ffprobe validity check
    if (!job.finalVideoPath || !fs.existsSync(job.finalVideoPath)) {
      structuralIssues.push('finalVideoPath is missing or the file does not exist')
    } else {
      try {
        const probe = await ffprobeJson(job.finalVideoPath)
        const vStream = probe.streams.find(s => s.codec_type === 'video')
        const aStream = probe.streams.find(s => s.codec_type === 'audio')
        if (!vStream) structuralIssues.push('finalVideoPath has no video stream')
        else if (vStream.width !== 1080 || vStream.height !== 1920) {
          structuralIssues.push(`finalVideoPath resolution ${vStream.width}x${vStream.height} — expected 1080x1920`)
        }
        if (!aStream) structuralIssues.push('finalVideoPath has no audio stream')
      } catch (err) {
        structuralIssues.push(`finalVideoPath failed ffprobe validation: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // motionScenes — must exist and match the chosen template's scene count.
    // 'clip' scenes are deliberately skipped by Motion Script (no clip renderer
    // yet — pre-existing Phase 1 gap, see motion-script.ts) so they're excluded
    // from the expected count too.
    if (!job.motionScenes || job.motionScenes.length === 0) {
      structuralIssues.push('motionScenes is missing or empty')
    } else {
      const spec = (job.motionTemplateId && MOTION_TEMPLATES[job.motionTemplateId]) || DEFAULT_MOTION_TEMPLATE
      const expected = spec.sceneSequence.filter(t => t !== 'clip').length
      if (job.motionScenes.length !== expected) {
        structuralIssues.push(`motionScenes count (${job.motionScenes.length}) does not match template "${spec.id}" sceneSequence length (${expected}, excluding unrendered 'clip' scenes)`)
      }
    }

    const captionLength = (job.caption ?? '').length + (job.hashtags ?? []).join(' ').length
    if (captionLength > 2200) structuralIssues.push(`Caption exceeds 2200 character limit (${captionLength} chars)`)

    const hashtagCount = job.hashtags?.length ?? 0
    if (hashtagCount < 20) structuralWarnings.push(`Only ${hashtagCount} hashtags — aim for 20-25`)
    if (hashtagCount > 30) structuralIssues.push(`${hashtagCount} hashtags exceeds Instagram limit of 30`)

    // Brand leak check — scene narration + caption, NOT slide copy
    const allCopyText = [
      ...(job.motionScenes ?? []).map(s => s.narration ?? ''),
      job.caption ?? '',
    ].join(' ').toLowerCase()

    if (allCopyText.includes('pix60')) {
      structuralIssues.push('Brand leak: "Pix60" found in scene narration or caption — must be removed. Pix60 is the platform, not the content brand.')
    }
  } else {
    const slideCount = selectedScript.slides.length
    if (slideCount < 5) structuralIssues.push(`Only ${slideCount} slides — minimum is 5`)
    if (slideCount > 10) structuralIssues.push(`${slideCount} slides exceeds Instagram max of 10`)

    const firstSlide = selectedScript.slides[0]
    const lastSlide = selectedScript.slides[slideCount - 1]
    if (firstSlide?.type !== 'hook') structuralIssues.push('First slide is not a hook')
    if (lastSlide?.type !== 'cta') structuralIssues.push('Last slide is not a CTA')

    const captionLength = (job.caption ?? '').length + (job.hashtags ?? []).join(' ').length
    if (captionLength > 2200) structuralIssues.push(`Caption exceeds 2200 character limit (${captionLength} chars)`)

    const hashtagCount = job.hashtags?.length ?? 0
    if (hashtagCount < 20) structuralWarnings.push(`Only ${hashtagCount} hashtags — aim for 20-25`)
    if (hashtagCount > 30) structuralIssues.push(`${hashtagCount} hashtags exceeds Instagram limit of 30`)

    // ── Brand leak check: "Pix60" must NOT appear in any content ─────────────
    const allCopyText = [
      ...selectedScript.slides.map(s => `${s.title} ${s.copy}`),
      job.caption ?? '',
    ].join(' ').toLowerCase()

    if (allCopyText.includes('pix60')) {
      structuralIssues.push('Brand leak: "Pix60" found in slide or caption copy — must be removed. Pix60 is the platform, not the content brand.')
    }
  }

  // ── LLM copy quality + brand presence check ────────────────────────────────
  const slidesSummary = job.format === 'motion_deck'
    ? (job.motionScenes ?? []).map(s => `[${s.type.toUpperCase()}] ${s.narration}`).join('\n')
    : selectedScript.slides.map(s => `[${s.type.toUpperCase()}] "${s.title}": ${s.copy}`).join('\n')

  const brandInstruction = brandName
    ? `Content brand: "${brandName}". Handle: "@${handle}". Verify the brand name or handle appears somewhere in slides or caption.`
    : 'No content brand configured — skip brand presence check.'

  const hardcodedPrompt = `You are the QA Agent for an AI Instagram carousel pipeline.

${brandInstruction}

Check in this order:

1. BRAND compliance:
   - If brand name is provided: flag as issue if brand name appears NOWHERE in copy or caption
   - Flag as CRITICAL ISSUE if "Pix60" appears anywhere — it is the internal platform name and must never appear in published content
   - Monochrome only (no color references in copy)

2. COPY quality:
   - No typos or grammatical errors
   - One idea per slide (not multiple claims)
   - Hook earns the swipe (first slide)
   - CTA earns the action (last slide)
   - No filler phrases ("In conclusion", "In this post", "Hey guys")
   - Slide copy concise — flag if any slide body is over 25 words

3. SLIDE ORDER:
   - Starts with hook, ends with CTA
   - Content slides flow logically

4. INSTAGRAM constraints:
   - Caption under 2200 characters
   - Hashtag count 20-30

Return ONLY valid JSON:
{
  "passed": true/false,
  "issues": ["Critical issue descriptions"],
  "warnings": ["Non-blocking notes"]
}`

  const appendContext = `${brandInstruction}

Check in this order:

1. BRAND compliance:
   - If brand name is provided: flag as issue if brand name appears NOWHERE in copy or caption
   - Flag as CRITICAL ISSUE if "Pix60" appears anywhere — it is the internal platform name and must never appear in published content
   - Monochrome only (no color references in copy)

2. COPY quality:
   - No typos or grammatical errors
   - One idea per slide (not multiple claims)
   - Hook earns the swipe (first slide)
   - CTA earns the action (last slide)
   - No filler phrases ("In conclusion", "In this post", "Hey guys")
   - Slide copy concise — flag if any slide body is over 25 words

3. SLIDE ORDER:
   - Starts with hook, ends with CTA
   - Content slides flow logically

4. INSTAGRAM constraints:
   - Caption under 2200 characters
   - Hashtag count 20-30

Return ONLY valid JSON:
{
  "passed": true/false,
  "issues": ["Critical issue descriptions"],
  "warnings": ["Non-blocking notes"]
}`

  const systemPrompt = loadAgentPrompt('qa', hardcodedPrompt, appendContext)

  const userPrompt = `Review this Instagram carousel:

Topic: ${topic?.title ?? 'Unknown'}

Slides:
${slidesSummary}

Caption:
${job.caption ?? ''}

Check copy quality, brand presence, Pix60 leak detection, and constraints. Return JSON only.`

  let qaResult: QAResult

  try {
    const response = await callHaiku(systemPrompt, userPrompt)
    const parsed = extractJSON<QAResult>(response)
    qaResult = {
      passed: structuralIssues.length === 0 && parsed.passed,
      issues: [...structuralIssues, ...(parsed.issues ?? [])],
      warnings: [...structuralWarnings, ...(parsed.warnings ?? [])],
    }
  } catch (err) {
    console.error('[QA] Failed to get Claude QA response:', err)
    qaResult = {
      passed: structuralIssues.length === 0,
      issues: structuralIssues,
      warnings: structuralWarnings,
    }
  }

  console.log(`[QA] Result: ${qaResult.passed ? 'PASSED' : 'FAILED'} (${qaResult.issues.length} issues, ${qaResult.warnings.length} warnings)`)

  const updatedJob: Partial<Job> = { qaResult }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
