/**
 * Brand slug + post slug rules for public blog URLs:
 *   pix60.com/<brand-slug>/<post-slug>
 * Pure functions only (no DB) so they can run in the browser and the server.
 */

// Top-level routes that already exist (or may exist) on the app. A brand slug
// equal to any of these would shadow a real page, so they are blocked.
export const RESERVED_SLUGS = new Set([
  'dashboard', 'login', 'logout', 'signup', 'api', 'admin', 'studio', 'settings',
  'connect', 'privacy', 'terms', 'about', 'pricing', 'contact', 'help', 'support',
  'blog', 'blogs', 'pix60', 'www', 'app', 'static', 'public', 'assets', 'images',
  'sitemap', 'robots', 'favicon', 'feed', 'rss', 'health', 'status', 'auth', 'password',
  'new', 'edit', 'preview', 'debug', 'test', 'null', 'undefined', '_next',
])

const BRAND_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/ // 3-30 chars, no leading/trailing hyphen

export function normalizeSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip accents
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Returns an error message, or null when the slug is acceptable. */
export function validateBrandSlug(slug: string): string | null {
  if (slug.length < 3) return 'Use at least 3 characters.'
  if (slug.length > 30) return 'Use 30 characters or fewer.'
  if (!BRAND_RE.test(slug)) return 'Use lowercase letters, numbers and hyphens only. No hyphen at the start or end.'
  if (RESERVED_SLUGS.has(slug)) return 'That name is reserved. Choose another.'
  return null
}

/** Suggest a brand slug from a brand name, e.g. "Acme Studio" -> "acme-studio". */
export function suggestBrandSlug(brandName: string): string {
  return normalizeSlug(brandName).slice(0, 30).replace(/-+$/g, '')
}

/** Post slug from a title: keeps it short and readable, max 80 chars. */
export function postSlugFromTitle(title: string): string {
  const s = normalizeSlug(title)
  if (s.length <= 80) return s
  return s.slice(0, 80).replace(/-[^-]*$/, '') // cut at a word boundary
}
