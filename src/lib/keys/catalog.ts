/**
 * Every API key / setting the app reads, in one list. The Settings page renders this;
 * getKey() rejects names that are not here.
 */

export type KeyGroup = 'ai' | 'publishing' | 'research' | 'site'

export interface KeyDef {
  name: string
  group: KeyGroup
  label: string
  kind: 'secret' | 'config' // secret = masked in the UI; config = shown in full
  helpUrl?: string
  help?: string
}

export const GROUP_LABEL: Record<KeyGroup, string> = {
  ai: 'AI',
  publishing: 'Publishing',
  research: 'Research',
  site: 'Site',
}

export const KEY_CATALOG: KeyDef[] = [
  // ── AI ──
  { name: 'ANTHROPIC_API_KEY', group: 'ai', label: 'Anthropic (Claude)', kind: 'secret', helpUrl: 'https://console.anthropic.com/settings/keys', help: 'Required. Writes topics, content, captions and QA.' },
  { name: 'OPENAI_API_KEY', group: 'ai', label: 'OpenAI', kind: 'secret', helpUrl: 'https://platform.openai.com/api-keys', help: 'Optional. Image generation (slide backgrounds, blog covers).' },
  { name: 'PERPLEXITY_API_KEY', group: 'ai', label: 'Perplexity', kind: 'secret', helpUrl: 'https://www.perplexity.ai/settings/api', help: 'Optional. Live research for topics and blog posts.' },
  { name: 'ELEVENLABS_API_KEY', group: 'ai', label: 'ElevenLabs', kind: 'secret', helpUrl: 'https://elevenlabs.io/app/settings/api-keys', help: 'Optional. Voiceover for Motion Deck.' },
  { name: 'ELEVENLABS_VOICE_ID', group: 'ai', label: 'ElevenLabs voice ID', kind: 'config', help: 'Optional. The voice used for voiceover.' },
  { name: 'SEEDANCE2AI_API_KEY', group: 'ai', label: 'Seedance (video clips)', kind: 'secret', help: 'Optional. Generates video clips for Reels.' },
  { name: 'SEEDANCE_WEBHOOK_URL', group: 'ai', label: 'Seedance webhook URL', kind: 'config', help: 'Optional. Only if your Seedance account uses a webhook.' },

  // ── Publishing ──
  { name: 'CLOUDINARY_CLOUD_NAME', group: 'publishing', label: 'Cloudinary cloud name', kind: 'config', helpUrl: 'https://console.cloudinary.com/settings/api-keys', help: 'Needed to publish to Instagram (it requires public image URLs).' },
  { name: 'CLOUDINARY_API_KEY', group: 'publishing', label: 'Cloudinary API key', kind: 'secret', helpUrl: 'https://console.cloudinary.com/settings/api-keys' },
  { name: 'CLOUDINARY_API_SECRET', group: 'publishing', label: 'Cloudinary API secret', kind: 'secret', helpUrl: 'https://console.cloudinary.com/settings/api-keys' },
  { name: 'META_ACCESS_TOKEN', group: 'publishing', label: 'Instagram access token', kind: 'secret', helpUrl: 'https://developers.facebook.com/tools/explorer/', help: 'Long-lived token for the Instagram Graph API.' },
  { name: 'META_IG_USER_ID', group: 'publishing', label: 'Instagram user ID', kind: 'config' },
  { name: 'INSTAGRAM_APP_ID', group: 'publishing', label: 'Instagram app ID', kind: 'config', helpUrl: 'https://developers.facebook.com/apps/', help: 'Only for the "Connect Instagram" button.' },
  { name: 'INSTAGRAM_APP_SECRET', group: 'publishing', label: 'Instagram app secret', kind: 'secret', helpUrl: 'https://developers.facebook.com/apps/' },
  { name: 'LINKEDIN_CLIENT_ID', group: 'publishing', label: 'LinkedIn client ID', kind: 'config', helpUrl: 'https://www.linkedin.com/developers/apps', help: 'Only for the "Connect LinkedIn" button.' },
  { name: 'LINKEDIN_CLIENT_SECRET', group: 'publishing', label: 'LinkedIn client secret', kind: 'secret', helpUrl: 'https://www.linkedin.com/developers/apps' },
  { name: 'LINKEDIN_ACCESS_TOKEN', group: 'publishing', label: 'LinkedIn access token', kind: 'secret', help: 'Manual alternative to the Connect button.' },
  { name: 'LINKEDIN_PERSON_URN', group: 'publishing', label: 'LinkedIn person URN', kind: 'config', help: 'Looks like urn:li:person:XXXX.' },

  // ── Research ──
  { name: 'GOOGLE_SEARCH_API_KEY', group: 'research', label: 'Google Custom Search key', kind: 'secret', helpUrl: 'https://developers.google.com/custom-search/v1/overview', help: 'Optional. Finds images for slides.' },
  { name: 'GOOGLE_SEARCH_CX', group: 'research', label: 'Google Custom Search engine ID', kind: 'config' },
  { name: 'GITHUB_TOKEN', group: 'research', label: 'GitHub token', kind: 'secret', helpUrl: 'https://github.com/settings/tokens', help: 'Optional. Higher rate limit for the topic scout.' },
  { name: 'PRODUCTHUNT_TOKEN', group: 'research', label: 'Product Hunt token', kind: 'secret', helpUrl: 'https://api.producthunt.com/v2/oauth/applications', help: 'Optional. Adds Product Hunt to the topic scout.' },

  // ── Site ──
  { name: 'SITE_URL', group: 'site', label: 'Public site URL', kind: 'config', help: 'Where your blog is reachable, e.g. https://blog.example.com. Used for links and sitemap.' },
]

export function findKeyDef(name: string): KeyDef | undefined {
  return KEY_CATALOG.find((k) => k.name === name)
}
