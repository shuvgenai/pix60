import { ScoutResult } from './types'

interface RssItem {
  title: string
  link: string
  pubDate: string | null
}

function stripCdata(s: string): string {
  const m = s.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/)
  return m ? m[1] : s
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function clean(s: string): string {
  return decodeEntities(stripCdata(s)).trim()
}

function toIso(dateStr: string | null): string | null {
  if (!dateStr) return null
  const d = new Date(dateStr)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// Hand-rolled regex extraction — these are known, stable RSS 2.0 feeds, not
// arbitrary/untrusted XML, so a full parser dependency isn't warranted (see spec).
function extractItems(xml: string): RssItem[] {
  const items: RssItem[] = []
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []
  for (const block of blocks) {
    const title = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1]
    const link = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1]
    const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]
    if (!title || !link) continue
    items.push({ title: clean(title), link: clean(link), pubDate: pubDate ? clean(pubDate) : null })
  }
  return items
}

async function fetchFeed(feedUrl: string, query: string): Promise<ScoutResult[]> {
  try {
    const res = await fetch(feedUrl)
    if (!res.ok) return []
    const xml = await res.text()
    const q = query.toLowerCase()
    let hostname = feedUrl
    try {
      hostname = new URL(feedUrl).hostname.replace(/^www\./, '')
    } catch {
      // keep feedUrl as fallback label
    }
    return extractItems(xml)
      .filter(item => item.title.toLowerCase().includes(q))
      .slice(0, 5)
      .map(item => ({
        source: 'rss' as const,
        title: item.title,
        snippet: `via ${hostname}`,
        url: item.link,
        publishedAt: toIso(item.pubDate),
      }))
  } catch {
    return []
  }
}

// Never throws — missing config, network error, or non-2xx all resolve to [].
export async function searchRss(query: string): Promise<ScoutResult[]> {
  const feeds = (process.env.SCOUT_RSS_FEEDS ?? '').split(',').map(f => f.trim()).filter(Boolean)
  if (!feeds.length) return []
  const settled = await Promise.allSettled(feeds.map(f => fetchFeed(f, query)))
  return settled.flatMap(r => (r.status === 'fulfilled' ? r.value : []))
}
