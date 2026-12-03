import { ScoutResult } from './types'

interface HFSpace {
  id: string
  likes?: number
  lastModified?: string
}

// Never throws — missing config, network error, or non-2xx all resolve to [].
export async function searchHuggingFace(query: string): Promise<ScoutResult[]> {
  const api = process.env.SCOUT_HF_API
  if (!api) return []
  try {
    const url = `${api}?search=${encodeURIComponent(query)}&sort=likes&direction=-1&limit=5`
    const res = await fetch(url)
    if (!res.ok) return []
    const data = await res.json()
    if (!Array.isArray(data)) return []
    return (data as HFSpace[])
      .filter(s => s.id)
      .map(s => ({
        source: 'huggingface' as const,
        title: s.id,
        snippet: `${s.likes ?? 0} likes on Hugging Face Spaces`,
        url: `https://huggingface.co/spaces/${s.id}`,
        publishedAt: s.lastModified ?? null,
      }))
  } catch {
    return []
  }
}
