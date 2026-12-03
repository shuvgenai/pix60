/**
 * The origin the BROWSER used (e.g. http://pix60.localhost), not the server's internal address.
 * Under `next start` (and Docker port mapping) `new URL(req.url).origin` is http://localhost:3000,
 * which is never what the user typed. Behind a reverse proxy the x-forwarded-* headers win.
 */
const HOST_RE = /^[a-z0-9.\-]+(:\d{1,5})?$|^\[[0-9a-f:]+\](:\d{1,5})?$/i

export function requestOrigin(req: { url: string; headers: Headers }): string {
  const first = (v: string | null) => (v ?? '').split(',')[0].trim()
  const host = first(req.headers.get('x-forwarded-host')) || first(req.headers.get('host'))
  if (host && HOST_RE.test(host)) {
    const fwdProto = first(req.headers.get('x-forwarded-proto'))
    const proto = fwdProto === 'https' || fwdProto === 'http' ? fwdProto : new URL(req.url).protocol.replace(':', '')
    return `${proto}://${host}`
  }
  return new URL(req.url).origin
}
