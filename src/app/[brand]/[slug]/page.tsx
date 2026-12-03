import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import BlogViewBeacon from '@/components/BlogViewBeacon'
import ClapButton from '@/components/ClapButton'
import ListenPlayer from '@/components/ListenPlayer'
import { clapVisitorHash, getClapState } from '@/lib/blog/claps'
import { renderMarkdown } from '@/lib/blog/markdown'
import {
  brandUrl, extractFaq, getBrand, getPublishedPost, postUrl, readingMinutes, safeJsonLd,
} from '@/lib/blog/public'

// Always read fresh: a post that is unpublished or edited must change immediately.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ brand: string; slug: string }> }

async function load(brandSlug: string, postSlug: string) {
  const brand = await getBrand(brandSlug)
  if (!brand) return null
  const post = await getPublishedPost(brand.userId, postSlug)
  if (!post) return null
  return { brand, post }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { brand: b, slug } = await params
  const data = await load(b, slug)
  if (!data) return { title: 'Page not found', robots: { index: false, follow: false } }
  const { brand, post } = data
  const url = postUrl(brand.slug, post.slug)
  const images = post.coverImageUrl ? [{ url: post.coverImageUrl, alt: post.coverAlt || post.title }] : undefined
  return {
    title: post.title,
    description: post.metaDescription || undefined,
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: {
      type: 'article',
      url,
      title: post.title,
      description: post.metaDescription || undefined,
      siteName: brand.name,
      publishedTime: post.publishedAt.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      images,
    },
    twitter: {
      card: post.coverImageUrl ? 'summary_large_image' : 'summary',
      title: post.title,
      description: post.metaDescription || undefined,
      images: post.coverImageUrl ? [post.coverImageUrl] : undefined,
    },
  }
}

const PROSE_CSS = `
.pub-prose { font-size: 18px; line-height: 1.8; color: #262626; }
.pub-prose h2 { font-size: 28px; line-height: 1.25; font-weight: 800; margin: 2em 0 .6em; letter-spacing: -0.015em; color: #000; }
.pub-prose h3 { font-size: 21px; font-weight: 700; margin: 1.6em 0 .5em; color: #000; }
.pub-prose p { margin: 0 0 1.25em; }
.pub-prose ul, .pub-prose ol { margin: 0 0 1.25em 1.4em; }
.pub-prose ul { list-style: disc; } .pub-prose ol { list-style: decimal; }
.pub-prose li { margin-bottom: .4em; }
.pub-prose a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
.pub-prose blockquote { border-left: 4px solid var(--accent); padding-left: 1.1em; margin: 1.5em 0; color: #525252; font-style: italic; }
.pub-prose table { border-collapse: collapse; margin: 1.5em 0; font-size: 16px; width: 100%; display: block; overflow-x: auto; }
.pub-prose th, .pub-prose td { border: 1px solid #e5e5e5; padding: 8px 12px; text-align: left; }
.pub-prose th { background: #fafafa; }
.pub-prose img { max-width: 100%; height: auto; border-radius: 14px; margin: 1.5em 0; }
.pub-prose hr { border: 0; border-top: 1px solid #e5e5e5; margin: 2em 0; }
.pub-prose .image-slot { display: none; }
@media (max-width: 640px) { .pub-prose { font-size: 17px; } .pub-prose h2 { font-size: 24px; } }
`

export default async function PublicPostPage({ params }: Props) {
  const { brand: b, slug } = await params
  const data = await load(b, slug)
  if (!data) notFound()
  const { brand, post } = data

  const url = postUrl(brand.slug, post.slug)
  const html = renderMarkdown(post.bodyMd)
  const faq = extractFaq(post.bodyMd)
  const date = post.publishedAt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })

  // Claps: neutral zeros if the claps table is unavailable, so the article itself never breaks.
  const h = await headers()
  const clapIp = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown'
  const clapState = await getClapState(post.id, clapVisitorHash(clapIp, h.get('user-agent') ?? '')).catch(() => ({ total: 0, mine: 0 }))

  const org = { '@type': 'Organization', name: brand.name, url: brandUrl(brand.slug) }
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.metaDescription || undefined,
    image: post.coverImageUrl ? [post.coverImageUrl] : undefined,
    datePublished: post.publishedAt.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    author: org,
    publisher: org,
    mainEntityOfPage: url,
  }
  const faqLd = faq.length >= 2 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  } : null

  const enc = encodeURIComponent
  return (
    <div style={{ ['--accent' as string]: brand.accentColor }} className="min-h-screen bg-white">
      <style>{PROSE_CSS}</style>
      <BlogViewBeacon brand={brand.slug} slug={post.slug} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(article) }} />
      {faqLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqLd) }} />}

      <header className="border-b border-neutral-100">
        <div className="max-w-3xl mx-auto px-5 h-14 flex items-center justify-between">
          <Link href={`/${brand.slug}`} className="font-black tracking-tight text-[17px] text-black">{brand.name}</Link>
          <Link href={`/${brand.slug}`} className="text-sm text-neutral-500 hover:text-black">All articles</Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-10 sm:py-14">
        <article>
          <p className="text-sm text-neutral-500 mb-4">{date} · {readingMinutes(post.bodyMd)} min read</p>
          <h1 className="text-[34px] sm:text-[46px] leading-[1.1] font-black tracking-tight text-black mb-6">{post.title}</h1>
          <div className="flex items-center gap-5 py-3 mb-6 border-y border-neutral-100">
            <ClapButton brand={brand.slug} slug={post.slug} initialTotal={clapState.total} initialMine={clapState.mine} />
          </div>
          {post.coverImageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={post.coverImageUrl} alt={post.coverAlt || post.title} fetchPriority="high" className="w-full rounded-2xl mb-10" />
          )}
          <ListenPlayer title={post.title} bodyMd={post.bodyMd} />
          <div className="pub-prose" dangerouslySetInnerHTML={{ __html: html }} />
        </article>

        <div className="mt-12 flex items-center gap-3">
          <ClapButton brand={brand.slug} slug={post.slug} initialTotal={clapState.total} initialMine={clapState.mine} />
          <span className="text-sm text-neutral-400">Enjoyed this? Give it a clap.</span>
        </div>

        <div className="mt-8 pt-6 border-t border-neutral-100 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-neutral-500">Share:</span>
          <a className="underline underline-offset-4 hover:text-black text-neutral-700" target="_blank" rel="noopener noreferrer"
            href={`https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`}>LinkedIn</a>
          <a className="underline underline-offset-4 hover:text-black text-neutral-700" target="_blank" rel="noopener noreferrer"
            href={`https://twitter.com/intent/tweet?url=${enc(url)}&text=${enc(post.title)}`}>X</a>
        </div>
      </main>

      <footer className="border-t border-neutral-100 py-8">
        <p className="max-w-3xl mx-auto px-5 text-sm text-neutral-400">© {new Date().getFullYear()} {brand.name}</p>
      </footer>
    </div>
  )
}
