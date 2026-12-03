import type { MetadataRoute } from 'next'
import { brandUrl, listAllPublished, postUrl, siteUrl } from '@/lib/blog/public'

// Public blog posts only: drafts and unpublished posts never appear here.
export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let posts: Awaited<ReturnType<typeof listAllPublished>> = []
  try {
    posts = await listAllPublished()
  } catch (err) {
    console.error('[sitemap] could not load published posts:', err)
  }

  const brands = [...new Set(posts.map(p => p.brand))]
  return [
    { url: siteUrl(), changeFrequency: 'monthly', priority: 0.5 },
    ...brands.map(b => ({ url: brandUrl(b), changeFrequency: 'weekly' as const, priority: 0.7 })),
    ...posts.map(p => ({ url: postUrl(p.brand, p.slug), lastModified: p.updatedAt, changeFrequency: 'monthly' as const, priority: 0.8 })),
  ]
}
