import Anthropic from '@anthropic-ai/sdk'
import { requireKey } from './keys'

let _client: Anthropic | null = null
let _clientKey: string | null = null

// SDK-level retries disabled — we handle retries ourselves with proper backoff.
// The client is rebuilt when the key changes in Settings.
function getClient(): Anthropic {
  const apiKey = requireKey('ANTHROPIC_API_KEY')
  if (!_client || _clientKey !== apiKey) {
    _client = new Anthropic({ apiKey, maxRetries: 0 })
    _clientKey = apiKey
  }
  return _client
}

const RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 300_000] // 30s, 1m, 2m, 5m

function isRetryable(err: unknown): boolean {
  if (err instanceof Anthropic.APIError) {
    // 429 rate limit, 500 internal error, 529 overloaded
    return err.status === 429 || err.status === 500 || err.status === 529
  }
  return false
}

async function withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  let lastErr: unknown
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (attempt < RETRY_DELAYS_MS.length && isRetryable(err)) {
        const delay = RETRY_DELAYS_MS[attempt]
        const status = err instanceof Anthropic.APIError ? err.status : '?'
        console.warn(`[Claude] ${label} attempt ${attempt + 1} failed (${status}) — retrying in ${delay / 1000}s`)
        await new Promise(r => setTimeout(r, delay))
      } else {
        break
      }
    }
  }
  throw lastErr
}

export async function callSonnet(systemPrompt: string, userPrompt: string, maxTokens = 4096): Promise<string> {
  const resp = await withRetry(
    () => getClient().messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
    'callSonnet',
  )
  const block = resp.content[0]
  return block.type === 'text' ? block.text : ''
}

export async function callHaiku(systemPrompt: string, userPrompt: string, maxTokens = 2048): Promise<string> {
  const resp = await withRetry(
    () => getClient().messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
    'callHaiku',
  )
  const block = resp.content[0]
  return block.type === 'text' ? block.text : ''
}

export function extractJSON<T>(text: string): T {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = match ? match[1].trim() : text.trim()
  return JSON.parse(raw) as T
}
