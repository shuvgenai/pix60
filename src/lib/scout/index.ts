import { ScoutResult } from './types'
import { searchHN } from './hn'
import { searchHuggingFace } from './huggingface'
import { searchProductHunt } from './producthunt'
import { searchGitHub } from './github'
import { searchRss } from './rss'
import { searchPerplexity } from './perplexity'

export type { ScoutResult, ScoutSource } from './types'

const MAX_RESULTS = 12

function stubResult(topicLabel: string, sourceUrl?: string | null): ScoutResult[] {
  return [{
    source: 'perplexity',
    title: topicLabel,
    snippet: sourceUrl ? `Manually entered with source: ${sourceUrl}` : 'Manually entered topic',
    url: sourceUrl ?? `https://perplexity.ai/search?q=${encodeURIComponent(topicLabel)}`,
    publishedAt: null,
  }]
}

// Runs every source in parallel. No individual source failure is ever visible
// here — each source function already swallows its own errors and returns [].
// All-empty falls back to a single stub result so the flow never dead-ends.
export async function searchAll(topicLabel: string, sourceUrl?: string | null): Promise<ScoutResult[]> {
  const settled = await Promise.allSettled([
    searchHN(topicLabel),
    searchHuggingFace(topicLabel),
    searchProductHunt(topicLabel),
    searchGitHub(topicLabel),
    searchRss(topicLabel),
    searchPerplexity(topicLabel, sourceUrl),
  ])

  const seen = new Set<string>()
  const merged: ScoutResult[] = []
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue
    for (const item of r.value) {
      if (seen.has(item.url)) continue
      seen.add(item.url)
      merged.push(item)
    }
  }

  if (!merged.length) return stubResult(topicLabel, sourceUrl)

  merged.sort((a, b) => {
    if (a.publishedAt && b.publishedAt) return b.publishedAt.localeCompare(a.publishedAt)
    if (a.publishedAt) return -1
    if (b.publishedAt) return 1
    return 0
  })

  return merged.slice(0, MAX_RESULTS)
}
