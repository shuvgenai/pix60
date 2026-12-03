/**
 * Blog Skills library — the "top blog writer + SEO" playbooks every blog agent
 * injects into its prompt.
 *
 * Layers (later wins):
 *   1. DEFAULT_SKILLS below (ships with the app, in git)
 *   2. Owner override: data/blog-skills/<id>.md (edit the file; no redeploy of code needed)
 *   3. Per-user extra rules: profile.blogRules (appended; can't remove core rules)
 */
import fs from 'fs'
import path from 'path'
import { readProfile } from '../state'

export type SkillId =
  | 'search-intent' | 'topic-rating' | 'headlines' | 'hooks' | 'structure'
  | 'on-page-seo' | 'credibility' | 'style' | 'images' | 'cta' | 'faq'

export const DEFAULT_SKILLS: Record<SkillId, string> = {
  'search-intent': `# Search intent
- Classify every topic: informational (learn), commercial (compare/choose), transactional (buy/sign up), navigational. Most blog posts should target informational or commercial.
- The first screen must answer the searcher's real question. Do not make them scroll for the answer.
- Match format to intent: how-to -> numbered steps; comparison -> table + verdict; "what is" -> definition in the first 2 sentences, then depth.
- One post = one primary keyword and one intent. Never mix intents in one post.`,

  'topic-rating': `# Topic rating rubric (score out of 100, justify every part)
- Search demand (25): do real people search this? Look at related questions and autocomplete-style phrasing. Say clearly that volume is an ESTIMATE.
- Competition gap (20): are the top results thin, outdated, generic or off-intent? High score only if we can clearly do better.
- Intent fit (15): is the intent clear and is it one we can fully satisfy in one post?
- Brand and audience fit (20): matches the brand's offer, audience, tone; respects topics to favor and avoid.
- Freshness and evergreen value (10): news spike (short life) vs lasting traffic.
- Source support (10): enough real, citable facts exist to write this without inventing anything.
Verdict: 80+ Strong, 60-79 Worth improving, under 60 Weak. For anything under 80 propose 2 sharper alternatives with their own scores. Never inflate scores to be agreeable.`,

  headlines: `# Headlines and titles
- Give 5 options, each a different formula: how-to, number list, question, contrarian/"why X is wrong", result-driven.
- SEO title: 50-60 characters, primary keyword near the front. On-page H1 may be more human, but must contain the keyword.
- Promise something specific and deliver it. No clickbait the post cannot pay off.
- Prefer concrete numbers, timeframes and outcomes over adjectives. Avoid: ultimate, game-changing, revolutionary, unlock, secret.`,

  hooks: `# Hooks and intros
- First 2 sentences: state the problem or the surprising fact. No throat-clearing ("In today's fast-paced world...").
- Pick one structure: PAS (problem, agitate, solution), curiosity gap, bold claim with proof, or short story with a point.
- Within the first 100 words: include the primary keyword naturally, say what the reader will get, and why it matters now.
- Keep the intro under 120 words.`,

  structure: `# Structure and outline
- One H1. H2s are the main answers; H3s only when an H2 needs sub-points. Each H2 should read as a question or a clear claim a searcher would recognise.
- Answer first, explain after: lead each section with the direct answer in 1-2 sentences, then support it. This wins featured snippets.
- Use lists for steps and options, tables for comparisons, short callouts for key takeaways.
- Include a "key takeaways" or summary near the top for posts over 1,200 words.
- Plan where images help (diagrams, screenshots, examples) and mark them. End with a clear next step.
- Target length by intent: how-to 1,000-1,600 words, comparison 1,200-2,000, news/explainer 700-1,200. Never pad.`,

  'on-page-seo': `# On-page SEO checklist
- Primary keyword in: title, H1, first 100 words, one H2, URL slug, meta description, and image alt text of the cover image. Use it naturally; never stuff.
- Meta description: 140-160 characters, includes keyword, states the benefit, ends with a reason to click.
- Slug: short, lowercase, hyphens, keyword first, no stop-word clutter, under 60 characters.
- Use 3-6 related terms and natural variations across the post (not a keyword list).
- Link out to 2-4 authoritative sources (open in new tab); add internal links to the brand's other posts when they exist.
- Every image has descriptive alt text. Headings must be in order (no skipping levels).
- Include FAQ section only when real follow-up questions exist.`,

  credibility: `# Credibility and E-E-A-T
- Every statistic, date, product claim or quote must come from the provided research sources. If a claim has no source, either remove it or phrase it as opinion.
- NEVER invent statistics, studies, quotes, customer names, or URLs. If data is missing, say so or leave it out.
- Cite sources inline by name ("according to X") and list them in a Sources section with URLs.
- Show first-hand experience where the brand provided it (examples, results, lessons). Do not fabricate personal anecdotes.
- Prefer recent sources. Mention the date when a fact may go out of date.`,

  style: `# Style and readability
- Write for the brand's audience in the brand's tone (from the profile). Plain words, active voice, one idea per paragraph.
- Paragraphs max 3-4 lines. Sentences mostly under 25 words. Vary rhythm.
- Be specific: concrete examples, numbers, named tools. Cut filler.
- Banned phrases: "In today's fast-paced world", "In conclusion", "It's important to note", "delve", "unlock", "game-changer", "landscape", "leverage", "revolutionize", "dive into", "seamless". Also avoid em-dash overuse and stacked adjectives.
- Never mention Pix60. The post is written in the brand's own name and voice.
- No markdown headings inside paragraphs; no emojis unless the brand voice uses them.`,

  images: `# Images
- Cover image: relevant to the topic, readable at small size, brand colors where possible, no embedded small text.
- In-article images should earn their place: diagram, screenshot, comparison, or example. Not decoration.
- Alt text: describe what the image shows in one natural sentence, include the keyword only when it truly fits. Never "image of".
- Mark each wanted image in the draft as [image: short description of what it should show].`,

  cta: `# Call to action
- One primary CTA per post, from the brand profile (offer/goal). Place it after the main value, and once softly near the top for long posts.
- State the benefit and the next step in one sentence. No pressure language.
- End with the CTA and the author/brand line. Do not add a generic "thanks for reading".`,

  faq: `# FAQ section
- Add 3-5 questions only if they are real follow-ups a searcher would ask (use the research "related questions").
- Each answer: 40-60 words, direct, no repeating the question.
- Format as H3 question + answer paragraph so it can be turned into FAQ schema.`,
}

/** Which playbooks each blog agent receives. */
export const AGENT_SKILLS: Record<string, SkillId[]> = {
  'topic-rater': ['topic-rating', 'search-intent'],
  outline: ['search-intent', 'headlines', 'structure', 'faq', 'images'],
  writer: ['hooks', 'structure', 'credibility', 'style', 'images', 'cta', 'on-page-seo', 'faq'],
  seo: ['on-page-seo', 'headlines', 'images', 'faq'],
  qa: ['credibility', 'style', 'on-page-seo'],
}

const OVERRIDE_DIR = path.join(process.cwd(), 'data', 'blog-skills')

function readSkill(id: SkillId): string {
  try {
    const p = path.join(OVERRIDE_DIR, `${id}.md`)
    if (fs.existsSync(p)) {
      const text = fs.readFileSync(p, 'utf8').trim()
      if (text) return text
    }
  } catch {
    // unreadable override -> fall back to the shipped default
  }
  return DEFAULT_SKILLS[id]
}

/**
 * Build the playbook block for an agent's prompt: the agent's skills, then the
 * user's own extra rules (if any). Unknown agent names throw so typos fail loudly.
 */
export function loadSkills(agent: keyof typeof AGENT_SKILLS | string, userId?: string): string {
  const ids = AGENT_SKILLS[agent]
  if (!ids) throw new Error(`Unknown blog agent for skills: ${agent}`)

  const parts = ids.map(readSkill)

  if (userId) {
    const extra = (readProfile(userId) as { blogRules?: string }).blogRules?.trim()
    if (extra) {
      parts.push(`# This brand's extra rules (follow these in addition to the playbooks above)\n${extra}`)
    }
  }
  return parts.join('\n\n---\n\n')
}
