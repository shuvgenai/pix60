import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { getKey } from '@/lib/keys'
import { requestOrigin } from '@/lib/request-origin'

// Instagram API with Instagram Login (not Basic Display — EOL Dec 2024, not
// Facebook Login) — direct-to-Instagram OAuth, no Facebook Page required.
// Authorize host is www.instagram.com, NOT api.instagram.com (that's used
// for the token exchange step only) — confirmed against current Meta docs.
// instagram_business_basic covers profile read; instagram_business_content_publish
// is the actual publish scope this app needs. Same dynamic redirect_uri
// pattern as LinkedIn's /api/connect/linkedin/route.ts — dev port drifts.
const SCOPES = 'instagram_business_basic,instagram_business_content_publish'
const STATE_COOKIE = 'pix60_ig_oauth_state'

export async function GET(req: Request) {
  const clientId = getKey('INSTAGRAM_APP_ID')
  if (!clientId) {
    return NextResponse.json({ error: 'Set INSTAGRAM_APP_ID in Settings → Publishing' }, { status: 500 })
  }

  const redirectUri = `${requestOrigin(req)}/api/connect/instagram/callback`
  const state = randomBytes(16).toString('hex')

  const authorizeUrl = new URL('https://www.instagram.com/oauth/authorize')
  authorizeUrl.searchParams.set('client_id', clientId)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('scope', SCOPES)
  authorizeUrl.searchParams.set('state', state)

  const res = NextResponse.redirect(authorizeUrl)
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: 'lax', maxAge: 600, path: '/' })
  return res
}
