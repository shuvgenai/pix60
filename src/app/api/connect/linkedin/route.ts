import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { getKey } from '@/lib/keys'
import { requestOrigin } from '@/lib/request-origin'

// openid+profile resolve /v2/userinfo (LinkedIn's current OIDC endpoint —
// /v2/me is deprecated for new apps); w_member_social is the actual publish
// scope. redirect_uri is derived from the incoming request's own origin
// unless LINKEDIN_REDIRECT_URI is set — dev port drifts (3000/3001/3005
// depending what's free), so whichever port is live must be registered as
// a redirect URL on the LinkedIn app.
const SCOPES = 'openid profile w_member_social'
const STATE_COOKIE = 'pix60_li_oauth_state'

export async function GET(req: Request) {
  const clientId = getKey('LINKEDIN_CLIENT_ID')
  if (!clientId) {
    return NextResponse.json({ error: 'Set LINKEDIN_CLIENT_ID in Settings → Publishing' }, { status: 500 })
  }

  const redirectUri = `${requestOrigin(req)}/api/connect/linkedin/callback`
  const state = randomBytes(16).toString('hex')

  const authorizeUrl = new URL('https://www.linkedin.com/oauth/v2/authorization')
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('client_id', clientId)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('scope', SCOPES)
  authorizeUrl.searchParams.set('state', state)

  const res = NextResponse.redirect(authorizeUrl)
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: 'lax', maxAge: 600, path: '/' })
  return res
}
