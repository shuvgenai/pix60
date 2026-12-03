import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getClapTotals } from '@/lib/blog/claps'
import { formatClaps } from '@/lib/blog/clap-math'
import { brandUrl, getBrand, listPublished, readingMinutes } from '@/lib/blog/public'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ brand: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { brand: b } = await params
  const brand = await getBrand(b)
  if (!brand) return { title: 'Page not found', robots: { index: false, follow: false } }
  const posts = await listPublished(brand.userId, 1)
  const title = `${brand.name} Blog`
  const description = `Articles and guides from ${brand.name}.`
  return {
    title,
    description,
    alternates: { canonical: brandUrl(brand.slug) },
    // An empty blog home should not be indexed.
    robots: { index: posts.length > 0, follow: true },
    openGraph: { type: 'website', url: brandUrl(brand.slug), title, description, siteName: brand.name },
  }
}

export default async function BrandBlogHome({ params }: Props) {
  const { brand: b } = await params
  const brand = await getBrand(b)
  if (!brand) notFound()
  const posts = await listPublished(brand.userId)
  const claps = await getClapTotals(posts.map(p => p.id)).catch(() => ({} as Record<string, number>))

  return (
    <div style={{ ['--accent' as string]: brand.accentColor }} className="min-h-screen bg-white">
      <header className="border-b border-neutral-100">
        <div className="max-w-4xl mx-auto px-5 h-14 flex items-center">
          <Link href={`/${brand.slug}`} className="font-black tracking-tight text-[17px] text-black">{brand.name}</Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-5 py-12">
        <h1 className="text-[34px] sm:text-[44px] font-black tracking-tight text-black mb-10">Blog</h1>

        {posts.length === 0 ? (
          <p className="text-neutral-500">No articles yet. Check back soon.</p>
        ) : (
          <div className="divide-y divide-neutral-100">
            {posts.map(p => (
              <Link key={p.id} href={`/${brand.slug}/${p.slug}`} className="group flex items-start gap-5 sm:gap-8 py-8 first:pt-0">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-neutral-500 mb-2">
                    {p.publishedAt.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                    {' · '}{readingMinutes(p.bodyMd)} min read
                    {(claps[p.id] ?? 0) > 0 && <>{' · '}<span aria-label={`${claps[p.id]} claps`}>👏 {formatClaps(claps[p.id])}</span></>}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-extrabold leading-snug text-black group-hover:underline underline-offset-4">{p.title}</h2>
                  {p.metaDescription && <p className="text-neutral-600 mt-2 text-[15px] leading-relaxed line-clamp-2">{p.metaDescription}</p>}
                </div>
                {p.coverImageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.coverImageUrl} alt={p.coverAlt || p.title} loading="lazy"
                    className="shrink-0 w-[104px] sm:w-[160px] aspect-[3/2] object-cover rounded-lg bg-neutral-100" />
                )}
              </Link>
            ))}
          </div>
        )}
      </main>

      <footer className="border-t border-neutral-100 py-8">
        <p className="max-w-4xl mx-auto px-5 text-sm text-neutral-400">© {new Date().getFullYear()} {brand.name}</p>
      </footer>
    </div>
  )
}
