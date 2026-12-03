import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { eq, and } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { socialConnections } from '@/lib/db/schema'
import { encrypt, getKey } from '@/lib/keys'
import { getCurrentUserId } from '@/lib/auth'
import { requestOrigin } from '@/lib/request-origin'

const STATE_COOKIE = 'pix60_ig_oauth_state'

export async function GET(req: Request) {
  const url = new URL(req.url)
  const origin = requestOrigin(req) // the address the browser used, not the server's internal one
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const authError = url.searchParams.get('error')

  const store = await cookies()
  const expectedState = store.get(STATE_COOKIE)?.value

  if (authError || !code || !state || !expectedState || state !== expectedState) {
    const res = NextResponse.redirect(new URL('/connect?error=instagram', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }

  const clientId = getKey('INSTAGRAM_APP_ID')
  const clientSecret = getKey('INSTAGRAM_APP_SECRET')
  const redirectUri = `${origin}/api/connect/instagram/callback`

  // Step 1: code -> short-lived (1hr) token. api.instagram.com, not graph.instagram.com.
  const shortLivedRes = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId ?? '',
      client_secret: clientSecret ?? '',
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code,
    }),
  })
  if (!shortLivedRes.ok) {
    const res = NextResponse.redirect(new URL('/connect?error=instagram_token', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }
  const shortLivedData = await shortLivedRes.json() as { access_token: string }

  // Step 2: short-lived -> long-lived (60 day) token. graph.instagram.com, GET.
  const exchangeUrl = new URL('https://graph.instagram.com/access_token')
  exchangeUrl.searchParams.set('grant_type', 'ig_exchange_token')
  exchangeUrl.searchParams.set('client_secret', clientSecret ?? '')
  exchangeUrl.searchParams.set('access_token', shortLivedData.access_token)
  const longLivedRes = await fetch(exchangeUrl)
  if (!longLivedRes.ok) {
    const res = NextResponse.redirect(new URL('/connect?error=instagram_exchange', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }
  const longLivedData = await longLivedRes.json() as { access_token: string; expires_in?: number }

  // Step 3: fetch id + username with the long-lived token.
  const profileUrl = new URL('https://graph.instagram.com/me')
  profileUrl.searchParams.set('fields', 'id,username')
  profileUrl.searchParams.set('access_token', longLivedData.access_token)
  const profileRes = await fetch(profileUrl)
  if (!profileRes.ok) {
    const res = NextResponse.redirect(new URL('/connect?error=instagram_userinfo', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }
  const profile = await profileRes.json() as { id: string; username?: string }

  const userId = await getCurrentUserId()
  const expiresAt = longLivedData.expires_in ? new Date(Date.now() + longLivedData.expires_in * 1000) : null
  const encryptedAccessToken = encrypt(longLivedData.access_token)

  const existing = await db
    .select({ id: socialConnections.id })
    .from(socialConnections)
    .where(and(eq(socialConnections.userId, userId), eq(socialConnections.platform, 'instagram')))

  if (existing.length > 0) {
    await db
      .update(socialConnections)
      .set({
        accessToken: encryptedAccessToken,
        expiresAt,
        platformAccountId: profile.id,
        platformAccountName: profile.username ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(socialConnections.userId, userId), eq(socialConnections.platform, 'instagram')))
  } else {
    await db.insert(socialConnections).values({
      userId,
      platform: 'instagram',
      accessToken: encryptedAccessToken,
      expiresAt,
      platformAccountId: profile.id,
      platformAccountName: profile.username ?? null,
    })
  }

  const res = NextResponse.redirect(new URL('/connect', origin))
  res.cookies.delete(STATE_COOKIE)
  return res
}
