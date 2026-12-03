/**
 * test-motion-mandate.mjs — validate Video Script agent motion rules.
 * Mirrors video-script.ts logic exactly: reads real SOUL.md + AGENTS.md,
 * sends same system/user prompt to Claude Sonnet, evaluates output.
 * DOES NOT write to any job data file. DOES NOT call Seedance/render.
 *
 * Usage:
 *   node --env-file=.env.local scripts/test-motion-mandate.mjs
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import Anthropic from '@anthropic-ai/sdk'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

// ── Read agent files (mirrors load-agent-prompt.ts) ──────────────────────────

function readAgentFile(agentId, filename) {
  const p = path.join(ROOT, 'data', 'agents', agentId, filename)
  try { return fs.readFileSync(p, 'utf8') } catch { return '' }
}

function loadAgentPrompt(agentId, fallback) {
  const soul   = readAgentFile(agentId, 'SOUL.md').trim()
  const agents = readAgentFile(agentId, 'AGENTS.md').trim()
  if (!soul && !agents) return fallback
  const parts = []
  if (soul)   parts.push(soul)
  if (agents) parts.push(agents)
  return parts.join('\n\n---\n\n')
}

// ── Fallback (mirrors video-script.ts FALLBACK_SYSTEM) ───────────────────────

const FALLBACK_SYSTEM = `You are the Video Script Agent for a Reel Carousel pipeline.
Your job: for each video slide, write one Seedance 2.0 generation prompt.
A Seedance prompt is a short, vivid visual scene description (2-4 sentences) that specifies:
- Subject and action (what is happening)
- Visual style (cinematic, motion graphics, abstract, etc.)
- Camera motion (push in, pull back, slow pan, static, etc.)
- Mood and lighting
- Duration hint (10-30 seconds)
Keep each prompt under 120 words. Output must be valid JSON.`

// ── Test job: Slack / calm-concept slides (mirrors slotDescriptions format) ───
// Two slides deliberately seeded with calm/abstract concepts that previously
// caused stillness prompts, plus one with an action concept for contrast.

const TOPIC = "Anthropic drops 'workplace AI agents' directly inside Slack"

const VIDEO_SLOTS = [
  {
    slideId: 3,
    title: 'Works while you sleep',
    copy: 'Every decision logged. Every action taken. Claude handles it — with or without you at your desk.',
    durationSec: 15,
    audio: true,
  },
  {
    slideId: 4,
    title: 'Quiet confidence',
    copy: 'No prompts. No hand-holding. Just results, delivered in the thread where your team already lives.',
    durationSec: 15,
    audio: true,
  },
  {
    slideId: 5,
    title: 'Speed of thought',
    copy: 'One @Claude mention. Instant research, drafted reply, action taken — before you finish your coffee.',
    durationSec: 15,
    audio: true,
  },
]

// ── Build prompts (mirrors video-script.ts lines 44-58) ──────────────────────

const slotDescriptions = VIDEO_SLOTS.map(slot =>
  `slideId: ${slot.slideId}, title: "${slot.title}", copy: "${slot.copy}", duration: ${slot.durationSec}s, audio: ${slot.audio}`
).join('\n')

const systemPrompt = loadAgentPrompt('video-script', FALLBACK_SYSTEM)

const userPrompt = `Topic: ${TOPIC}

Write a Seedance 2.0 video generation prompt for each of these video slides:
${slotDescriptions}

Return JSON:
{
  "prompts": [
    { "slideId": 1, "prompt": "Cinematic push-in on a smartphone screen showing a calendar app..." }
  ]
}`

// ── Claude call (mirrors callSonnet in video-script.ts) ──────────────────────

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

console.log('[test] System prompt loaded from SOUL.md + AGENTS.md')
console.log('[test] Calling Claude Sonnet...\n')

const message = await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 2048,
  messages: [
    { role: 'user', content: `${systemPrompt}\n\n${userPrompt}` }
  ],
})

const rawText = message.content[0].text

// ── Parse JSON (mirrors extractJSON in video-script.ts) ──────────────────────

function extractJSON(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const src = fenced ? fenced[1] : text
  const match = src.match(/\{[\s\S]*\}/)
  if (!match) throw new Error('No JSON object found in response')
  return JSON.parse(match[0])
}

const parsed = extractJSON(rawText)
const prompts = parsed.prompts ?? []

// ── Evaluation ────────────────────────────────────────────────────────────────

const APPROVED_MOVES = [
  'slow dolly push-in', 'slow dolly push in',
  'slow pull-back', 'slow pull back',
  'parallax pan',
  'gentle orbit',
  'rack focus',
  'tilt-up', 'tilt up',
  'tilt-down', 'tilt down',
  'handheld drift',
  // also accept common equivalents that carry explicit motion
  'dolly', 'pull back', 'pull-back', 'push in', 'push-in', 'tilt', 'orbit', 'pan', 'drift',
]

const BANNED_TOKENS = [
  'still', 'static', 'locked-off', 'locked off',
  'no camera movement', 'absolute stillness',
  'motionless', 'frozen', 'at rest', 'no motion',
]

// Subject motion: look for verbs that indicate something is actually moving
const MOTION_VERBS = [
  'stream', 'flow', 'popul', 'fill', 'appear', 'mov', 'grow', 'scroll',
  'type', 'cursor', 'animat', 'flash', 'pulse', 'drift', 'rise', 'fall',
  'expand', 'spread', 'spin', 'turn', 'pass', 'run', 'walk', 'unfold',
  'build', 'form', 'emerge', 'cascade', 'tick', 'count', 'progress',
  'render', 'generat', 'creat', 'updat', 'refresh', 'load', 'notif',
  'light', 'glow', 'flicker', 'wave', 'branch', 'connect', 'link',
]

function checkCameraMove(prompt) {
  const lc = prompt.toLowerCase()
  return APPROVED_MOVES.some(m => lc.includes(m))
}

function checkSubjectMotion(prompt) {
  const lc = prompt.toLowerCase()
  return MOTION_VERBS.some(v => lc.includes(v))
}

function checkNoBannedTokens(prompt) {
  const lc = prompt.toLowerCase()
  const found = BANNED_TOKENS.filter(t => lc.includes(t))
  return { pass: found.length === 0, found }
}

// ── Report ────────────────────────────────────────────────────────────────────

console.log('='.repeat(72))
console.log('MOTION MANDATE TEST — Video Script Agent')
console.log(`System prompt source: SOUL.md + AGENTS.md (${systemPrompt === FALLBACK_SYSTEM ? 'FALLBACK' : 'LIVE FILES'})`)
console.log('='.repeat(72))

let allPass = true

for (const { slideId, prompt } of prompts) {
  const slot = VIDEO_SLOTS.find(s => s.slideId === slideId) ?? { title: '?' }
  const camMove   = checkCameraMove(prompt)
  const subjMotion = checkSubjectMotion(prompt)
  const banned    = checkNoBannedTokens(prompt)
  const rowPass   = camMove && subjMotion && banned.pass
  if (!rowPass) allPass = false

  console.log(`\nSlide ${slideId}: "${slot.title}"`)
  console.log(`${'─'.repeat(70)}`)
  console.log(`Prompt:\n  ${prompt.replace(/\n/g, '\n  ')}`)
  console.log(`\nCamera move present:   ${camMove   ? '✓ PASS' : '✗ FAIL'}`)
  console.log(`Subject motion present: ${subjMotion ? '✓ PASS' : '✗ FAIL'}`)
  console.log(`No banned tokens:       ${banned.pass ? '✓ PASS' : `✗ FAIL  [found: ${banned.found.join(', ')}]`}`)
  console.log(`Overall:                ${rowPass    ? '✓ PASS' : '✗ FAIL'}`)
}

console.log('\n' + '='.repeat(72))
console.log(`VERDICT: ${allPass ? '✓ ALL SLIDES PASS — mandate is effective' : '✗ ONE OR MORE SLIDES FAILED — tighten the rule'}`)
console.log('='.repeat(72) + '\n')

if (!allPass) process.exit(1)
