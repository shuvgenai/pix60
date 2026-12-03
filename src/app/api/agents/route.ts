import { NextResponse } from 'next/server'
import { listAgentIds, readAgentFile } from '@/lib/workspace'

const AGENT_META: Record<string, { num: string; name: string; role: string; emoji: string; tools: string[] }> = {
  schedule:      { num: '01', name: 'Schedule',       role: 'Pipeline Ignition',    emoji: '⏰', tools: ['node-cron', 'pipeline-state-read', 'pipeline-state-write'] },
  research:      { num: '02', name: 'Research',       role: 'Signal Gatherer',      emoji: '🔍', tools: ['perplexity-sonar', 'youtube-data-api', 'meta-graph-api', 'tiktok-research-api', 'site-fetch'] },
  topics:        { num: '03', name: 'Trending Topics', role: 'Topic Curator',        emoji: '📈', tools: ['claude-haiku', 'pipeline-state-read'] },
  'asset-builder': { num: '04', name: 'Asset Builder',  role: 'Asset Collector',      emoji: '📦', tools: ['site-fetch', 'image-search', 'filesystem-write'] },
  content:       { num: '05', name: 'Content',         role: 'Copy Writer',          emoji: '✍️', tools: ['claude-sonnet'] }, // was 'script' key — folder renamed to match content.ts's runtime id
  composer:      { num: '06', name: 'Composer',        role: 'Copy-Asset Mapper',    emoji: '🔗', tools: ['filesystem-read', 'filesystem-write'] },
  'slide-design': { num: '07', name: 'Slide Design',   role: 'Visual Designer',      emoji: '🎨', tools: ['gpt-image-2', 'recraft-4', 'filesystem-write'] },
  caption:       { num: '08', name: 'Caption',         role: 'Caption Writer',       emoji: '💬', tools: ['claude-sonnet'] },
  qa:            { num: '09', name: 'QA',              role: 'Quality Guard',        emoji: '✅', tools: ['claude-haiku', 'filesystem-read'] },
  publisher:     { num: '10', name: 'Publisher',       role: 'Instagram Publisher',  emoji: '🚀', tools: ['meta-graph-api'] },
  'video-script': { num: '11', name: 'Reel Agent',      role: 'Reel Copy Writer',     emoji: '🎬', tools: ['claude-sonnet'] },
  render:        { num: '12', name: 'Render',          role: 'Video Generator',      emoji: '🎥', tools: ['seedance-2', 'cloudinary'] },
  'motion-script': { num: '13', name: 'Motion Deck Agent', role: 'Motion Deck Copywriter', emoji: '🎞️', tools: ['claude-sonnet'] },
}

export async function GET() {
  try {
    let ids = listAgentIds()
    if (ids.length === 0) {
      const { initAgentConfigs } = await import('@/lib/init-agents')
      initAgentConfigs()
      ids = listAgentIds()
    }
    const agents = ids.map(id => {
      const soul = readAgentFile(id, 'SOUL.md')
      const rules = readAgentFile(id, 'AGENTS.md')
      const meta = AGENT_META[id] ?? { num: '00', name: id, role: '', emoji: '🤖', tools: [] }
      return { id, ...meta, soul, rules }
    })
    return NextResponse.json({ agents })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
