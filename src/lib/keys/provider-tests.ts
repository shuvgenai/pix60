/**
 * "Test" buttons on the Settings page: one cheap authenticated request per provider.
 * Messages never include the key. Dependencies are injected so this runs under node --test.
 */
import { GROUP_LABEL, findKeyDef } from './catalog.ts'

export interface TestResult {
  ok: boolean
  message: string
}

interface Deps {
  fetchImpl?: typeof fetch
  getKey: (name: string) => string | undefined
}

const TIMEOUT_MS = 8000

function missing(name: string): TestResult {
  const group = findKeyDef(name)?.group
  return { ok: false, message: `Set ${name} in Settings${group ? ` → ${GROUP_LABEL[group]}` : ''}` }
}

export async function testProvider(provider: string, deps: Deps): Promise<TestResult> {
  const f = deps.fetchImpl ?? fetch
  const need = (name: string) => deps.getKey(name)

  let label: string
  let url: string
  let init: RequestInit

  switch (provider) {
    case 'anthropic': {
      const key = need('ANTHROPIC_API_KEY')
      if (!key) return missing('ANTHROPIC_API_KEY')
      label = 'Anthropic'
      url = 'https://api.anthropic.com/v1/models?limit=1'
      init = { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } }
      break
    }
    case 'openai': {
      const key = need('OPENAI_API_KEY')
      if (!key) return missing('OPENAI_API_KEY')
      label = 'OpenAI'
      url = 'https://api.openai.com/v1/models'
      init = { headers: { Authorization: `Bearer ${key}` } }
      break
    }
    case 'perplexity': {
      const key = need('PERPLEXITY_API_KEY')
      if (!key) return missing('PERPLEXITY_API_KEY')
      label = 'Perplexity'
      url = 'https://api.perplexity.ai/chat/completions'
      init = {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'sonar', max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] }),
      }
      break
    }
    case 'cloudinary': {
      const cloud = need('CLOUDINARY_CLOUD_NAME')
      const key = need('CLOUDINARY_API_KEY')
      const secret = need('CLOUDINARY_API_SECRET')
      if (!cloud) return missing('CLOUDINARY_CLOUD_NAME')
      if (!key) return missing('CLOUDINARY_API_KEY')
      if (!secret) return missing('CLOUDINARY_API_SECRET')
      label = 'Cloudinary'
      url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/resources/image?max_results=1`
      init = { headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}` } }
      break
    }
    default:
      return { ok: false, message: `No test available for "${provider}"` }
  }

  try {
    const res = await f(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (res.ok) return { ok: true, message: `${label} accepted the key` }
    if (res.status === 401 || res.status === 403) return { ok: false, message: `${label} rejected the key (HTTP ${res.status})` }
    return { ok: false, message: `${label} returned an unexpected response (HTTP ${res.status})` }
  } catch {
    return { ok: false, message: `${label} is unreachable (network error or timeout)` }
  }
}
