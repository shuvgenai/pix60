/**
 * Is this request coming from "this computer" (safe to leave open with no password), or from the network?
 *
 * Local = the browser used localhost, *.localhost (pix60.localhost), 127.x, ::1 or the bare name "pix60",
 * AND no reverse proxy is in front (a proxy adds x-forwarded-* headers), AND PIX60_PUBLIC is not set.
 * LAN addresses (192.168.x.x, 10.x.x.x) are deliberately NOT local: anyone on the network can reach them.
 *
 * Limit: the Host header is chosen by the client. A client that reaches the port directly (no proxy) can
 * send "Host: localhost". So any install whose port is reachable from outside must set PIX60_PUBLIC=1
 * (the cloud compose files do) — then the host name is ignored and the install counts as public.
 */

type HeaderReader = { get(name: string): string | null }

const LOCAL_NAMES = new Set(['localhost', 'pix60', '::1'])

export function isLocalHostname(hostHeader: string | null | undefined): boolean {
  let h = (hostHeader ?? '').trim().toLowerCase()
  if (!h) return false
  if (h.startsWith('[')) {
    // [::1]:3000
    const end = h.indexOf(']')
    if (end === -1) return false
    h = h.slice(1, end)
  } else if ((h.match(/:/g) ?? []).length === 1) {
    h = h.slice(0, h.indexOf(':')) // strip :port
  }
  if (LOCAL_NAMES.has(h)) return true
  if (h.endsWith('.localhost')) return true
  return /^127(\.\d{1,3}){3}$/.test(h)
}

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * Next.js itself adds x-forwarded-host (= the Host header) and x-forwarded-for (= the socket address) to every
 * request, so their mere presence does NOT mean a proxy is in front. A real proxy shows up as a forwarded host that
 * differs from Host, a non-loopback client address, or a standard "Forwarded" header.
 */
function looksProxied(headers: HeaderReader): boolean {
  if (headers.get('forwarded')) return true
  const host = (headers.get('host') ?? '').trim().toLowerCase()
  const fwdHost = (headers.get('x-forwarded-host') ?? '').trim().toLowerCase()
  if (fwdHost && fwdHost !== host) return true
  const fwdFor = headers.get('x-forwarded-for')
  if (fwdFor && !fwdFor.split(',').every((ip) => LOOPBACK_IPS.has(ip.trim().toLowerCase()))) return true
  return false
}

const LOOPBACK_BINDS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/**
 * "Local" is an explicit opt-in, never a guess. The launchers that bind to 127.0.0.1 (pix60 start/dev, pnpm dev, the
 * default Docker compose) set PIX60_LOCAL_ONLY=1. Anything else (a bare `next start`, a server, a proxy) defaults to
 * "public" and stays locked until an admin password exists. A wider bind (PIX60_BIND=0.0.0.0) cancels the opt-in.
 */
export function localOnlyEnabled(env: Record<string, string | undefined>): boolean {
  if (env.PIX60_LOCAL_ONLY !== '1') return false
  const bind = (env.PIX60_BIND ?? '').trim().toLowerCase()
  return bind === '' || LOOPBACK_BINDS.has(bind)
}

export function isLocalRequest(headers: HeaderReader, publicFlag: boolean, localOnly: boolean): boolean {
  if (publicFlag || !localOnly) return false
  if (looksProxied(headers)) return false
  return isLocalHostname(headers.get('host'))
}

export type SetupGate = 'allow' | 'setup' | 'block'

// API routes that stay open while locked: first-run setup, health check, public blog counters.
const OPEN_API_WHILE_LOCKED = ['/api/setup', '/api/health', '/api/blog/view', '/api/blog/clap']
// Owner-only pages. Everything else (landing page, login, public blog, robots.txt, sitemap.xml) stays public.
const PRIVATE_PAGES = ['/dashboard', '/connect', '/settings', '/studio', '/admin']
const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')

/**
 * No admin password yet + request from the network = lock the owner's pages and APIs until /setup is done.
 * The landing page and public blog stay visible. 'setup' = redirect a private page to /setup; 'block' = refuse an API call (503).
 */
export function setupGate(opts: { hasPassword: boolean; local: boolean; path: string }): SetupGate {
  if (opts.hasPassword || opts.local) return 'allow'
  if (under(opts.path, '/api')) return OPEN_API_WHILE_LOCKED.some((p) => under(opts.path, p)) ? 'allow' : 'block'
  return PRIVATE_PAGES.some((p) => under(opts.path, p)) ? 'setup' : 'allow'
}
