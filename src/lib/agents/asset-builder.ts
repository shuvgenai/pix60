/**
 * Asset Builder Agent — runs AFTER Gate 1 (topic approved).
 * Builds a job-specific asset folder with:
 *   - Brand assets (logo/wordmark) from shared library
 *   - Topic brief (approved topic + evidence)
 *   - Content sources (research URLs relevant to approved topic)
 *   - Images (Google Image Search if GOOGLE_SEARCH_API_KEY set, else placeholders)
 *
 * All brand assets also saved to workspace/library/ for reuse across jobs.
 * Slide Design agent reads assets/topic_brief.json + assets/images/ when building slides.
 */

import fs from 'fs'
import path from 'path'
import { Job } from '../schemas'
import { writeJob } from '../state'
import { getKey } from '../keys'
import { ensureJobDir, writeJobFile, ensureLibraryDir, writeLibraryFile, getLibraryDir } from '../workspace'

// ── Brand SVG assets ──────────────────────────────────────────────────────────
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" rx="20" fill="black"/>
  <text x="14" y="80" font-family="Inter,sans-serif" font-size="54" font-weight="900" fill="white" letter-spacing="-0.05em">P</text>
</svg>`

const WORDMARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64">
  <rect width="240" height="64" rx="12" fill="black"/>
  <text x="16" y="46" font-family="Inter,sans-serif" font-size="38" font-weight="900" fill="white" letter-spacing="-0.04em">PIX60</text>
</svg>`

// ── Google Image Search ───────────────────────────────────────────────────────
async function searchImages(query: string, count: number = 5): Promise<string[]> {
  const apiKey = getKey('GOOGLE_SEARCH_API_KEY')
  const cx = getKey('GOOGLE_SEARCH_CX')
  if (!apiKey || !cx) return []

  try {
    const url = `https://www.googleapis.com/customsearch/v1?key=${apiKey}&cx=${cx}&q=${encodeURIComponent(query)}&searchType=image&num=${count}&safe=active`
    const res = await fetch(url)
    if (!res.ok) return []
    const data = await res.json() as { items?: { link: string }[] }
    return (data.items ?? []).map(i => i.link).filter(Boolean)
  } catch (err) {
    console.warn('[AssetBuilder] Google image search failed:', err)
    return []
  }
}

async function downloadImage(url: string, dest: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) return false
    const ct = res.headers.get('content-type') ?? ''
    if (!ct.startsWith('image/')) return false
    const buf = Buffer.from(await res.arrayBuffer())
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, buf)
    return true
  } catch {
    return false
  }
}

// ── Main agent ────────────────────────────────────────────────────────────────
export async function runAssetBuilder(job: Job): Promise<Partial<Job>> {
  console.log('[AssetBuilder] Starting — approved topic:', job.topic)

  const folderPath = ensureJobDir(job.id)
  ensureLibraryDir()

  // ── 1. Brand assets (shared library + job folder) ──
  writeLibraryFile('brand/pix60_logo.svg', LOGO_SVG)
  writeLibraryFile('brand/pix60_wordmark.svg', WORDMARK_SVG)
  writeJobFile(job.id, 'assets/brand/pix60_logo.svg', LOGO_SVG)
  writeJobFile(job.id, 'assets/brand/pix60_wordmark.svg', WORDMARK_SVG)

  // ── 2. Topic brief ──
  const selectedTopic = job.topics?.find(t => t.id === job.selectedTopicId)
  const topicBrief = {
    topicId: job.selectedTopicId,
    title: job.topic ?? selectedTopic?.title ?? 'Unknown',
    score: selectedTopic?.score ?? 0,
    evidence: selectedTopic?.evidence ?? '',
    approvedAt: new Date().toISOString(),
  }
  writeJobFile(job.id, 'assets/topic_brief.json', JSON.stringify(topicBrief, null, 2))

  // ── 3. Content sources from research (all + topic-filtered) ──
  const allSources = (job.researchData ?? []).map((r, i) => ({
    id: i + 1,
    claim: r.claim,
    source: r.source,
    sourceType: r.sourceType,
    url: r.url,
    freshness: r.freshness,
    engagementSignal: r.engagementSignal,
  }))
  writeJobFile(job.id, 'assets/content/sources.json', JSON.stringify(allSources, null, 2))

  // Key quotes: high-engagement items
  const keyQuotes = allSources
    .filter(r => /\d+[kKmM]/.test(r.engagementSignal) || r.engagementSignal.includes('trending'))
    .slice(0, 10)
    .map(r => `"${r.claim}"\n— ${r.source}\n${r.url}`)
    .join('\n\n')
  if (keyQuotes) {
    writeJobFile(job.id, 'assets/content/key_quotes.txt', keyQuotes)
  }

  // ── 4. Topic-relevant images ──
  const imageDir = path.join(folderPath, 'assets', 'images')
  const libraryImageDir = path.join(getLibraryDir(), 'images')
  const topicSlug = (job.topic ?? 'topic').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)

  // Check shared library for already-downloaded images for this topic
  let existingImages: string[] = []
  if (fs.existsSync(libraryImageDir)) {
    existingImages = fs.readdirSync(libraryImageDir)
      .filter(f => f.startsWith(topicSlug) && /\.(png|jpg|jpeg|webp)$/i.test(f))
  }

  if (existingImages.length > 0) {
    // Copy from library to job folder
    console.log(`[AssetBuilder] Found ${existingImages.length} cached images in library`)
    for (const img of existingImages) {
      const src = path.join(libraryImageDir, img)
      const dst = path.join(imageDir, img)
      fs.copyFileSync(src, dst)
    }
  } else {
    // Try to fetch new images
    const imageUrls = await searchImages(`${job.topic} monochrome minimal`, 5)
    let downloaded = 0
    for (let i = 0; i < imageUrls.length; i++) {
      const ext = imageUrls[i].split('.').pop()?.split('?')[0]?.toLowerCase() ?? 'jpg'
      const safeExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg'
      const filename = `${topicSlug}_${String(i + 1).padStart(2, '0')}.${safeExt}`
      const jobDest = path.join(imageDir, filename)
      const libDest = path.join(libraryImageDir, filename)
      const ok = await downloadImage(imageUrls[i], jobDest)
      if (ok) {
        // Also save to library for future reuse
        fs.copyFileSync(jobDest, libDest)
        downloaded++
      }
    }
    console.log(`[AssetBuilder] Downloaded ${downloaded} images`)

    if (downloaded === 0) {
      // Write placeholder manifest so slide design knows what prompts to use
      const placeholders = (selectedTopic?.evidence ?? job.topic ?? 'topic carousel')
        .split('.')
        .filter(Boolean)
        .slice(0, 5)
        .map((ev, i) => ({
          slot: i + 1,
          filename: `${topicSlug}_${String(i + 1).padStart(2, '0')}_placeholder.txt`,
          suggestedPrompt: `Monochrome minimalist illustration: ${ev.trim()}`,
        }))
      writeJobFile(job.id, 'assets/images/manifest.json', JSON.stringify(placeholders, null, 2))
    }
  }

  // ── 5. Asset manifest (for Slide Design agent) ──
  const assetManifest = {
    topic: topicBrief,
    brand: {
      logo: 'assets/brand/pix60_logo.svg',
      wordmark: 'assets/brand/pix60_wordmark.svg',
    },
    sourcesFile: 'assets/content/sources.json',
    imagesDir: 'assets/images/',
    totalSources: allSources.length,
  }
  writeJobFile(job.id, 'assets/manifest.json', JSON.stringify(assetManifest, null, 2))

  console.log(`[AssetBuilder] Folder ready: ${folderPath}`)

  const updatedJob: Partial<Job> = { folderPath }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
