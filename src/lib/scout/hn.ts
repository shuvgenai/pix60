import { ScoutResult } from './types'

interface HNHit {
  title: string | null
  url: string | null
  points: number | null
  num_comments: number | null
  created_at: string | null
  objectID: string
}

// Never throws — missing config, network error, or non-2xx all resolve to [].
export async function searchHN(query: string): Promise<ScoutResult[]> {
  const api = process.env.SCOUT_HN_API
  if (!api) return []
  try {
    const url = `${api}?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=5`
    const res = await fetch(url)
    if (!res.ok) return []
    const data = await res.json() as { hits?: HNHit[] }
    return (data.hits ?? [])
      .filter(h => h.title)
      .map(h => ({
        source: 'hn' as const,
        title: h.title as string,
        snippet: `${h.points ?? 0} points, ${h.num_comments ?? 0} comments on Hacker News`,
        url: h.url ?? `https://news.ycombinator.com/item?id=${h.objectID}`,
        publishedAt: h.created_at ?? null,
      }))
  } catch {
    return []
  }
}
