/**
 * POST /api/topics/search
 * Manual topic research — accepts a free-text prompt (optionally containing a URL),
 * queries every Scout source in parallel (src/lib/scout), and returns a ranked list
 * of real results ready to launch via promoteTopic.
 *
 * Does NOT write any job or touch any pipeline state.
 */

import { NextResponse } from 'next/server'
import { searchAll } from '@/lib/scout'

function extractUrl(text: string): { url: string | null; subject: string } {
  const match = text.match(/https?:\/\/\S+/)
  const url = match?.[0] ?? null
  const subject = text.replace(url ?? '', '').trim()
  return { url, subject }
}

export async function POST(req: Request) {
  try {
    const { prompt } = await req.json() as { prompt?: string }
    if (!prompt?.trim()) {
      return NextResponse.json({ error: 'prompt required' }, { status: 400 })
    }

    const { url: sourceUrl, subject } = extractUrl(prompt.trim())
    const topicLabel = subject || prompt.trim()

    console.log(`[Scout] Searching for: "${topicLabel}"${sourceUrl ? ` (source: ${sourceUrl})` : ''}`)

    const results = await searchAll(topicLabel, sourceUrl)

    console.log(`[Scout] Done — ${results.length} result(s)`)

    return NextResponse.json({ results })
  } catch (err) {
    console.error('[Scout] Error:', err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
