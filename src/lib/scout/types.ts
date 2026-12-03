export type ScoutSource = 'hn' | 'huggingface' | 'producthunt' | 'github' | 'rss' | 'perplexity'

export interface ScoutResult {
  source: ScoutSource
  title: string
  snippet: string
  url: string
  publishedAt: string | null
}
