import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { eq, and } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { socialConnections } from '@/lib/db/schema'
import { encrypt, getKey } from '@/lib/keys'
import { getCurrentUserId } from '@/lib/auth'
import { requestOrigin } from '@/lib/request-origin'

const STATE_COOKIE = 'pix60_li_oauth_state'

export async function GET(req: Request) {
  const url = new URL(req.url)
  const origin = requestOrigin(req) // the address the browser used, not the server's internal one
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const authError = url.searchParams.get('error')

  const store = await cookies()
  const expectedState = store.get(STATE_COOKIE)?.value

  if (authError || !code || !state || !expectedState || state !== expectedState) {
    const res = NextResponse.redirect(new URL('/connect?error=linkedin', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }

  const clientId = getKey('LINKEDIN_CLIENT_ID')
  const clientSecret = getKey('LINKEDIN_CLIENT_SECRET')
  const redirectUri = `${origin}/api/connect/linkedin/callback`

  const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId ?? '',
      client_secret: clientSecret ?? '',
    }),
  })
  if (!tokenRes.ok) {
    const res = NextResponse.redirect(new URL('/connect?error=linkedin_token', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }
  const tokenData = await tokenRes.json() as {
    access_token: string
    expires_in?: number
    refresh_token?: string
  }

  const userInfoRes = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  if (!userInfoRes.ok) {
    const res = NextResponse.redirect(new URL('/connect?error=linkedin_userinfo', origin))
    res.cookies.delete(STATE_COOKIE)
    return res
  }
  const userInfo = await userInfoRes.json() as { sub: string; name?: string }

  const userId = await getCurrentUserId()
  const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null
  const encryptedAccessToken = encrypt(tokenData.access_token)
  const encryptedRefreshToken = tokenData.refresh_token ? encrypt(tokenData.refresh_token) : null
  const platformAccountId = `urn:li:person:${userInfo.sub}`

  const existing = await db
    .select({ id: socialConnections.id })
    .from(socialConnections)
    .where(and(eq(socialConnections.userId, userId), eq(socialConnections.platform, 'linkedin')))

  if (existing.length > 0) {
    await db
      .update(socialConnections)
      .set({
        accessToken: encryptedAccessToken,
        refreshToken: encryptedRefreshToken,
        expiresAt,
        platformAccountId,
        platformAccountName: userInfo.name ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(socialConnections.userId, userId), eq(socialConnections.platform, 'linkedin')))
  } else {
    await db.insert(socialConnections).values({
      userId,
      platform: 'linkedin',
      accessToken: encryptedAccessToken,
      refreshToken: encryptedRefreshToken,
      expiresAt,
      platformAccountId,
      platformAccountName: userInfo.name ?? null,
    })
  }

  const res = NextResponse.redirect(new URL('/connect', origin))
  res.cookies.delete(STATE_COOKIE)
  return res
}
