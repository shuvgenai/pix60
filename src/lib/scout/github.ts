import { ScoutResult } from './types'
import { getKey } from '../keys'

interface GHItem {
  full_name: string
  description: string | null
  html_url: string
  stargazers_count: number
  pushed_at: string | null
}

// Never throws — missing config, network error, or non-2xx all resolve to [].
export async function searchGitHub(query: string): Promise<ScoutResult[]> {
  const api = process.env.SCOUT_GITHUB_API
  if (!api) return []
  try {
    const url = `${api}?q=${encodeURIComponent(query)}+in:name,description&sort=stars&order=desc&per_page=5`
    const token = getKey('GITHUB_TOKEN')
    const res = await fetch(url, {
      headers: token ? { Authorization: `token ${token}` } : undefined,
    })
    if (!res.ok) return []
    const data = await res.json() as { items?: GHItem[] }
    return (data.items ?? []).map(i => ({
      source: 'github' as const,
      title: i.full_name,
      snippet: `${i.description ?? ''} — ${i.stargazers_count} stars`.trim(),
      url: i.html_url,
      publishedAt: i.pushed_at ?? null,
    }))
  } catch {
    return []
  }
}
