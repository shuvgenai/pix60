'use client'

import { useEffect } from 'react'

/**
 * Counts one view of a public blog post. Runs only in a real browser, so crawlers that
 * do not run JavaScript are never counted. Fails silently; never affects the page.
 */
export default function BlogViewBeacon({ brand, slug }: { brand: string; slug: string }) {
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const body = JSON.stringify({
        brand,
        slug,
        referrer: document.referrer || null,
        utm: params.get('utm_source'),
      })
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/blog/view', new Blob([body], { type: 'application/json' }))
      } else {
        void fetch('/api/blog/view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
      }
    } catch {
      // analytics must never break the page
    }
  }, [brand, slug])
  return null
}
