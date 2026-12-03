import type { MetadataRoute } from 'next'
import { siteUrl } from '@/lib/blog/public'

// Public blog pages are crawlable; every private area of the app is not.
// Dynamic: the sitemap URL comes from Settings (SITE_URL), which must not be frozen at build time
// (and `next build` must never open the database).
export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/dashboard', '/admin', '/api', '/studio', '/settings', '/connect', '/login'],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  }
}
