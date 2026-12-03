import Link from 'next/link'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { getCurrentUserId } from '@/lib/auth'
import { db } from '@/lib/db/client'
import { socialConnections } from '@/lib/db/schema'

const SKIP_COOKIE = 'pix60_connect_skipped'
const SKIP_MAX_AGE = 60 * 60 * 24 * 180 // 180 days

async function skipConnect() {
  'use server'
  const store = await cookies()
  store.set(SKIP_COOKIE, '1', { maxAge: SKIP_MAX_AGE, httpOnly: true, sameSite: 'lax' })
  redirect('/dashboard')
}

const ERROR_MESSAGES: Record<string, string> = {
  linkedin: 'LinkedIn sign-in was cancelled or denied.',
  linkedin_token: 'LinkedIn rejected the token exchange. Try connecting again.',
  linkedin_userinfo: "Couldn't fetch your LinkedIn profile after signing in.",
  instagram: 'Instagram sign-in was cancelled or denied.',
  instagram_token: 'Instagram rejected the token exchange. Try connecting again.',
  instagram_exchange: "Couldn't upgrade the Instagram token to a long-lived one.",
  instagram_userinfo: "Couldn't fetch your Instagram profile after signing in.",
}

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const { error } = await searchParams
  const userId = await getCurrentUserId()
  const rows = await db
    .select()
    .from(socialConnections)
    .where(eq(socialConnections.userId, userId))

  const instagram = rows.find((r) => r.platform === 'instagram')
  const linkedin = rows.find((r) => r.platform === 'linkedin')

  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-6 py-16">
      <div className="w-full max-w-[520px]">
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-black rounded-2xl mb-5">
            <span className="text-white text-xl font-black tracking-tighter">P</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight mb-1">Connect your accounts</h1>
          <p className="text-sm text-neutral-400">Pix60 publishes directly to the accounts you connect here.</p>
        </div>

        {error && ERROR_MESSAGES[error] && (
          <div className="mb-6 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 text-center">
            {ERROR_MESSAGES[error]}
          </div>
        )}

        <div className="space-y-4">
          <AccountCard
            platform="Instagram"
            connected={!!instagram}
            accountName={instagram?.platformAccountName ?? instagram?.platformAccountId}
            connectHref="/api/connect/instagram"
            signupHref="https://www.instagram.com/accounts/emailsignup/"
            signupNote="Requires a free Instagram Business or Creator account."
          />
          <AccountCard
            platform="LinkedIn"
            connected={!!linkedin}
            accountName={linkedin?.platformAccountName ?? linkedin?.platformAccountId}
            connectHref="/api/connect/linkedin"
            signupHref="https://www.linkedin.com/signup"
          />
        </div>

        <form action={skipConnect} className="mt-8 text-center">
          <button
            type="submit"
            className="text-sm text-neutral-400 hover:text-black transition-colors underline underline-offset-4"
          >
            Skip for now
          </button>
        </form>
      </div>
    </div>
  )
}

function AccountCard({
  platform,
  connected,
  accountName,
  connectHref,
  signupHref,
  signupNote,
}: {
  platform: string
  connected: boolean
  accountName?: string
  connectHref: string
  signupHref: string
  signupNote?: string
}) {
  return (
    <div className="border border-neutral-100 rounded-2xl p-6 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-bold">{platform}</span>
        {connected && (
          <span className="text-[11px] font-bold text-white bg-black px-2.5 py-1 rounded-full">Connected</span>
        )}
      </div>

      {connected ? (
        <>
          <p className="text-sm text-neutral-500 mb-4">{accountName}</p>
          <form action={`/api/connect/${platform.toLowerCase()}/disconnect`} method="POST">
            <button
              type="submit"
              className="w-full border border-neutral-200 text-sm font-semibold py-3 rounded-full hover:border-neutral-400 transition-all"
            >
              Disconnect
            </button>
          </form>
        </>
      ) : (
        <>
          <Link
            href={connectHref}
            className="block w-full text-center bg-black text-white text-sm font-semibold py-3 rounded-full hover:bg-neutral-800 transition-all mb-3"
          >
            Connect {platform}
          </Link>
          <p className="text-xs text-neutral-300 text-center">
            Don&apos;t have an account?{' '}
            <a href={signupHref} target="_blank" rel="noopener noreferrer" className="underline hover:text-neutral-500">
              Sign up
            </a>
            {signupNote && <span className="block mt-1">{signupNote}</span>}
          </p>
        </>
      )}
    </div>
  )
}
