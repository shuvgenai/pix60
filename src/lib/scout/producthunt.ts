import { ScoutResult } from './types'
import { getKey } from '../keys'

interface PHNode {
  name: string
  tagline: string
  url: string
  votesCount: number
  createdAt: string | null
}

// ProductHunt v2 API has no full-text search field — fetch recent posts and
// keyword-filter client-side on name/tagline instead.
// Never throws — missing config, network error, or non-2xx all resolve to [].
export async function searchProductHunt(query: string): Promise<ScoutResult[]> {
  const api = process.env.SCOUT_PRODUCTHUNT_API
  const token = getKey('PRODUCTHUNT_TOKEN')
  if (!api || !token) return []
  try {
    const gql = `query { posts(first: 20, order: NEWEST) { edges { node { name tagline url votesCount createdAt } } } }`
    const res = await fetch(api, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gql }),
    })
    if (!res.ok) return []
    const data = await res.json() as { data?: { posts?: { edges?: { node: PHNode }[] } } }
    const edges = data.data?.posts?.edges ?? []
    const q = query.toLowerCase()
    return edges
      .map(e => e.node)
      .filter(n => n.name.toLowerCase().includes(q) || n.tagline.toLowerCase().includes(q))
      .map(n => ({
        source: 'producthunt' as const,
        title: n.name,
        snippet: `${n.tagline} — ${n.votesCount} votes on Product Hunt`,
        url: n.url,
        publishedAt: n.createdAt ?? null,
      }))
  } catch {
    return []
  }
}
