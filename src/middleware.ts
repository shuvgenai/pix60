import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getPasswordHash, session } from '@/lib/admin-password/store'
import { SESSION_COOKIE } from '@/lib/admin-password/session'
import { isCrossSiteWrite } from '@/lib/csrf-guard'
import { requestOrigin } from '@/lib/request-origin'
import { isLocalRequest, localOnlyEnabled, setupGate } from '@/lib/admin-password/public-host'

// Self-host edition. Two layers:
//  1) ALWAYS: block cross-site writes to /api (another website's page posting to this app in your browser).
//  2) Only when an admin password is set (Settings, recommended for server installs): the dashboard,
//     connect and settings pages and every /api route except the few public ones need a session.
//     With no password (the default, localhost-only install) everything is open.
// Public blog pages (/<brand>/<slug>), the landing page, robots.txt and sitemap.xml stay open.
export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}

const PROTECTED_PAGES = ['/dashboard', '/connect', '/settings']
const PUBLIC_API = ['/api/auth/login', '/api/health', '/api/blog/view', '/api/blog/clap']

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname

  if (isCrossSiteWrite({ method: req.method, path, origin: req.headers.get('origin'), expected: requestOrigin(req) })) {
    return NextResponse.json({ error: 'Cross-site request blocked' }, { status: 403 })
  }

  const hasPassword = getPasswordHash() !== null

  // A hosted install (reached over the network / behind a proxy, or PIX60_PUBLIC=1) with no admin password yet
  // must not be open to whoever finds the URL: lock it down until the owner claims it at /setup.
  // Fail closed: a request counts as local only when the launcher said so (PIX60_LOCAL_ONLY=1, loopback bind).
  const local = isLocalRequest(req.headers, process.env.PIX60_PUBLIC === '1', localOnlyEnabled(process.env))
  const gate = setupGate({ hasPassword, local, path })
  if (gate === 'block') return NextResponse.json({ error: 'Setup required. Open /setup.' }, { status: 503 })
  if (gate === 'setup') {
    const url = req.nextUrl.clone()
    url.pathname = '/setup'
    url.search = ''
    return NextResponse.redirect(url)
  }

  if (!hasPassword) return NextResponse.next()

  const isApi = under(path, '/api')
  if (isApi ? PUBLIC_API.some((p) => under(path, p)) : !PROTECTED_PAGES.some((p) => under(path, p))) {
    return NextResponse.next()
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value ?? ''
  if (session().verify(token)) return NextResponse.next()

  if (isApi) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const url = req.nextUrl.clone()
  url.pathname = '/login'
  url.search = `?next=${encodeURIComponent(path)}`
  return NextResponse.redirect(url)
}
