import { NextRequest, NextResponse } from 'next/server'
import { readJobForUser, writeJob } from '@/lib/state'
import { writeJobFile } from '@/lib/workspace'
import { getCurrentUserId } from '@/lib/auth'
import { getKey } from '@/lib/keys'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; slideId: string }> }
) {
  try {
    const { id, slideId } = await params
    const body = await req.json() as { prompt: string }
    const slideIdNum = Number(slideId)

    if (!body.prompt?.trim()) {
      return NextResponse.json({ error: 'prompt is required' }, { status: 400 })
    }

    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })
    if (!job.slides) return NextResponse.json({ error: 'No slides on this job' }, { status: 400 })

    const slide = job.slides.find(s => s.id === slideIdNum)
    if (!slide) return NextResponse.json({ error: `Slide ${slideId} not found` }, { status: 404 })

    const baseStyle = 'monochrome, black and white, high contrast, minimalist, white background'
    const fullPrompt = `${body.prompt}. ${baseStyle}.`

    let imagePath: string | null = null

    const openaiKey = getKey('OPENAI_API_KEY')
    if (openaiKey) {
      const resp = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-image-1',
          prompt: fullPrompt,
          n: 1,
          size: '1024x1280',
          quality: 'standard',
          response_format: 'b64_json',
        }),
      })
      if (resp.ok) {
        const data = await resp.json() as { data?: { b64_json?: string }[] }
        const b64 = data.data?.[0]?.b64_json
        if (b64) {
          const filename = `slides/slide_${slideIdNum.toString().padStart(2, '0')}.png`
          writeJobFile(id, filename, Buffer.from(b64, 'base64'))
          imagePath = filename
        }
      }
    }

    if (!imagePath) {
      // Save the prompt as placeholder
      const filename = `slides/slide_${slideIdNum.toString().padStart(2, '0')}_regen_prompt.txt`
      writeJobFile(id, filename, fullPrompt)
      imagePath = filename
    }

    const updatedSlides = job.slides.map(s =>
      s.id === slideIdNum ? { ...s, imagePath } : s
    )

    writeJob({ ...job, slides: updatedSlides })
    return NextResponse.json({ slide: updatedSlides.find(s => s.id === slideIdNum), imagePath })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
