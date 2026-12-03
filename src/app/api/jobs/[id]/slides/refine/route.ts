import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'
import Anthropic from '@anthropic-ai/sdk'

const client = new Anthropic()

const BRAND_SYSTEM = `You are a brand copywriter for an Instagram carousel studio.
Brand voice: Direct, confident, sharp. Monochrome aesthetic. Tight copy — every word earns its place.
Rules:
- Slide titles: max 6 words, punchy, no filler
- Slide copy: max 30 words, active voice, no exclamation marks
- Never use: amazing, incredible, revolutionary, game-changer, leverage, utilize
- Output ONLY JSON — no markdown, no explanation`

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const body = await req.json() as { prompt: string; slideId?: number }

    if (!body.prompt?.trim()) {
      return NextResponse.json({ error: 'prompt is required' }, { status: 400 })
    }

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.slides) return NextResponse.json({ error: 'No slides on this job' }, { status: 400 })

    // Single-slide refine
    if (body.slideId != null) {
      const slide = job.slides.find(s => s.id === body.slideId)
      if (!slide) return NextResponse.json({ error: 'Slide not found' }, { status: 404 })

      const message = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 300,
        system: BRAND_SYSTEM,
        messages: [{
          role: 'user',
          content: `Refine this slide. User instruction: "${body.prompt}"

Current slide:
Title: ${slide.title}
Copy: ${slide.copy}
Type: ${slide.type}

Return JSON: { "title": "...", "copy": "..." }`,
        }],
      })

      const text = message.content[0].type === 'text' ? message.content[0].text : ''
      const jsonMatch = text.match(/\{[\s\S]*\}/)
      if (!jsonMatch) return NextResponse.json({ error: 'Claude returned no JSON' }, { status: 500 })

      const refined = JSON.parse(jsonMatch[0]) as { title?: string; copy?: string }
      const updatedSlides = job.slides.map(s =>
        s.id === body.slideId
          ? { ...s, ...(refined.title && { title: refined.title }), ...(refined.copy && { copy: refined.copy }) }
          : s
      )
      writeJob({ ...job, slides: updatedSlides })
      return NextResponse.json({ slides: updatedSlides, refined })
    }

    // Full-deck refine
    const slidesJson = job.slides.map(s => ({
      id: s.id,
      type: s.type,
      title: s.title,
      copy: s.copy,
    }))

    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1500,
      system: BRAND_SYSTEM,
      messages: [{
        role: 'user',
        content: `Refine all slides in this carousel deck. User instruction: "${body.prompt}"

Topic: ${job.topic ?? 'unknown'}
Slides:
${JSON.stringify(slidesJson, null, 2)}

Return JSON array with same ids: [{ "id": N, "title": "...", "copy": "..." }, ...]`,
      }],
    })

    const text = message.content[0].type === 'text' ? message.content[0].text : ''
    const jsonMatch = text.match(/\[[\s\S]*\]/)
    if (!jsonMatch) return NextResponse.json({ error: 'Claude returned no JSON' }, { status: 500 })

    const refined = JSON.parse(jsonMatch[0]) as { id: number; title?: string; copy?: string }[]
    const refinedMap = new Map(refined.map(r => [r.id, r]))
    const updatedSlides = job.slides.map(s => {
      const r = refinedMap.get(s.id)
      if (!r) return s
      return { ...s, ...(r.title && { title: r.title }), ...(r.copy && { copy: r.copy }) }
    })

    writeJob({ ...job, slides: updatedSlides })
    return NextResponse.json({ slides: updatedSlides, refined })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
