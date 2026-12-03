/**
 * Publisher Agent — posts approved carousel to Instagram via Meta Graph API.
 * Requires: META_ACCESS_TOKEN, META_IG_USER_ID
 * For real publish: also requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
 * Without META credentials, logs what would be published and returns a stub result.
 */

import fs from 'fs'
import path from 'path'
import { v2 as cloudinary } from 'cloudinary'
import sharp from 'sharp'
import { Job, PublishResult, PublishResultPublished, ReelSlot } from '../schemas'
import { writeJob } from '../state'
import { readJobFile, getJobDir } from '../workspace'
import { assertJobSafe } from '../safety-gate'
import { getKey, hasCloudinary, cloudinaryCreds } from '../keys'

// ── Cloudinary upload ─────────────────────────────────────────────────────────

function configureCloudinary() {
  cloudinary.config(cloudinaryCreds())
}

async function convertAndUpload(pngPath: string, publicId: string): Promise<string> {
  // Convert PNG → JPEG buffer (Instagram requires JPEG)
  const jpegBuffer = await sharp(pngPath)
    .jpeg({ quality: 92 })
    .toBuffer()

  // Upload to Cloudinary, get back a public HTTPS URL
  const result = await new Promise<{ secure_url: string }>((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        resource_type: 'image',
        format: 'jpg',
        overwrite: true,
        folder: 'pix60',
      },
      (error, result) => {
        if (error || !result) reject(error ?? new Error('Cloudinary upload failed'))
        else resolve(result as { secure_url: string })
      }
    ).end(jpegBuffer)
  })

  return result.secure_url
}

// ── Permalink resolution ────────────────────────────────────────────────────
// media_publish only returns { id } — the numeric media ID, never a valid public
// URL path. The real shortcode permalink (instagram.com/p/{code}/ or /reel/{code}/)
// requires a separate GET .../{media-id}?fields=permalink call. Retries briefly in
// case the field isn't populated the instant media_publish returns.

async function fetchPermalink(baseUrl: string, mediaId: string, accessToken: string): Promise<string> {
  const maxAttempts = 5
  const intervalMs = 1500
  let lastError: string | undefined

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const resp = await fetch(`${baseUrl}/${mediaId}?fields=permalink&access_token=${accessToken}`)
    const data = await resp.json() as { permalink?: string; error?: { message: string } }
    console.log(`[Publisher] permalink fetch attempt ${attempt}/${maxAttempts} for ${mediaId}: ${JSON.stringify(data)}`)
    if (data.permalink) return data.permalink
    lastError = data.error?.message
    if (attempt < maxAttempts) await new Promise(r => setTimeout(r, intervalMs))
  }

  throw new Error(`[Publisher] Failed to fetch permalink for media ${mediaId} after ${maxAttempts} attempts: ${lastError ?? 'no permalink in response'}`)
}

// ── Instagram API (Instagram Login flow — graph.instagram.com) ────────────────

async function publishToInstagram(
  igUserId: string,
  accessToken: string,
  imageUrls: string[],
  caption: string
): Promise<PublishResultPublished> {
  // Instagram Login flow uses graph.instagram.com, NOT graph.facebook.com
  const baseUrl = `https://graph.instagram.com/v21.0`

  // Resolve the real IG user_id for this token (Instagram Login returns a different ID than Facebook)
  const meResp = await fetch(`${baseUrl}/me?fields=user_id,username&access_token=${accessToken}`)
  const me = await meResp.json() as { user_id?: string; username?: string; error?: { message: string } }
  console.log(`[Publisher] /me response: ${JSON.stringify(me)}`)
  if (!me.user_id) throw new Error(`Cannot resolve IG user_id: ${me.error?.message}`)
  console.log(`[Publisher] Verified IG account: @${me.username} (user_id=${me.user_id})`)
  const resolvedUserId = me.user_id

  // Poll a container until status_code=FINISHED (or ERROR/EXPIRED); max ~30s
  async function waitForContainer(containerId: string, label: string): Promise<void> {
    const maxAttempts = 15
    const intervalMs = 2000
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await new Promise(r => setTimeout(r, intervalMs))
      const pollResp = await fetch(
        `${baseUrl}/${containerId}?fields=status_code,status&access_token=${accessToken}`
      )
      const poll = await pollResp.json() as { status_code?: string; status?: string; error?: { message: string } }
      console.log(`[Publisher] ${label} poll #${attempt}: ${JSON.stringify(poll)}`)
      if (poll.status_code === 'FINISHED') return
      if (poll.status_code === 'ERROR' || poll.status_code === 'EXPIRED') {
        throw new Error(`${label} container ${containerId} failed with status: ${poll.status_code} — ${poll.status ?? ''}`)
      }
      // IN_PROGRESS or undefined — keep waiting
    }
    throw new Error(`${label} container ${containerId} did not reach FINISHED after ${maxAttempts} polls`)
  }

  // Step 1: Create + wait for media containers for each image
  const containerIds: string[] = []

  for (let i = 0; i < imageUrls.length; i++) {
    const url = imageUrls[i]
    const resp = await fetch(`${baseUrl}/${resolvedUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image_url: url,
        is_carousel_item: true,
        access_token: accessToken,
      }),
    })
    const data = await resp.json() as { id?: string; error?: { message: string } }
    console.log(`[Publisher] Item container ${i + 1} response: ${JSON.stringify(data)}`)
    if (!data.id) throw new Error(`Failed to create item container ${i + 1}: ${data.error?.message}`)
    containerIds.push(data.id)
    await waitForContainer(data.id, `Item[${i + 1}]`)
    console.log(`[Publisher] Item container ${i + 1} FINISHED (id=${data.id})`)
  }

  // Step 2: Create carousel container + wait
  const carouselResp = await fetch(`${baseUrl}/${resolvedUserId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_type: 'CAROUSEL',
      children: containerIds,
      caption,
      access_token: accessToken,
    }),
  })
  const carousel = await carouselResp.json() as { id?: string; error?: { message: string } }
  console.log(`[Publisher] Carousel container response: ${JSON.stringify(carousel)}`)
  if (!carousel.id) throw new Error(`Failed to create carousel container: ${carousel.error?.message}`)
  await waitForContainer(carousel.id, 'Carousel')
  console.log(`[Publisher] Carousel container FINISHED (id=${carousel.id})`)

  // Step 3: Publish
  const publishResp = await fetch(`${baseUrl}/${resolvedUserId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      creation_id: carousel.id,
      access_token: accessToken,
    }),
  })
  const published = await publishResp.json() as { id?: string; error?: { message: string } }
  console.log(`[Publisher] media_publish response: ${JSON.stringify(published)}`)
  if (!published.id) throw new Error(`Failed to publish: ${published.error?.message}`)

  const postUrl = await fetchPermalink(baseUrl, published.id, accessToken)

  return {
    postId: published.id,
    postUrl,
    publishedAt: new Date().toISOString(),
  }
}

// ── Instagram Reel Carousel (mixed image + video children) ────────────────────

async function publishReelToInstagram(
  igUserId: string,
  accessToken: string,
  job: Job,
  captionText: string,
): Promise<PublishResultPublished> {
  const baseUrl = `https://graph.instagram.com/v21.0`

  // Resolve real IG user_id via /me (same as image carousel)
  const meResp = await fetch(`${baseUrl}/me?fields=user_id,username&access_token=${accessToken}`)
  const me = await meResp.json() as { user_id?: string; username?: string; error?: { message: string } }
  console.log(`[Publisher/Reel] /me response: ${JSON.stringify(me)}`)
  if (!me.user_id) throw new Error(`Cannot resolve IG user_id: ${me.error?.message}`)
  const resolvedUserId = me.user_id

  async function waitForContainer(containerId: string, label: string, maxAttempts = 20): Promise<void> {
    const intervalMs = 3000
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await new Promise(r => setTimeout(r, intervalMs))
      const pollResp = await fetch(
        `${baseUrl}/${containerId}?fields=status_code,status&access_token=${accessToken}`
      )
      const poll = await pollResp.json() as { status_code?: string; status?: string; error?: { message: string } }
      console.log(`[Publisher/Reel] ${label} poll #${attempt}: ${JSON.stringify(poll)}`)
      if (poll.status_code === 'FINISHED') return
      if (poll.status_code === 'ERROR' || poll.status_code === 'EXPIRED') {
        throw new Error(`${label} container ${containerId} failed: ${poll.status_code}`)
      }
    }
    throw new Error(`${label} container ${containerId} did not reach FINISHED after ${maxAttempts} polls`)
  }

  const slots = job.reelSlots ?? []
  const slides = job.slides ?? []
  const jobDir = getJobDir(job.id)

  // Build ordered list of child media inputs — image slides + video slides
  const containerIds: string[] = []

  for (const slide of slides) {
    const slot: ReelSlot | undefined = slots.find(s => s.slideId === slide.id)
    const isVideo = slot?.mediaType === 'video' && !!slot.clipUrl

    if (isVideo) {
      // Video child container
      const resp = await fetch(`${baseUrl}/${resolvedUserId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_url: slot!.clipUrl,
          media_type: 'VIDEO',
          is_carousel_item: true,
          access_token: accessToken,
        }),
      })
      const data = await resp.json() as { id?: string; error?: { message: string } }
      console.log(`[Publisher/Reel] Video child ${slide.id} response: ${JSON.stringify(data)}`)
      if (!data.id) throw new Error(`Failed to create video container for slide ${slide.id}: ${data.error?.message}`)
      containerIds.push(data.id)
      await waitForContainer(data.id, `VideoChild[${slide.id}]`, 100)  // 100 × 3s = 5 min
    } else {
      // Image child container — convert PNG to JPEG and upload to Cloudinary first
      if (!slide.imagePath) continue
      const pngPath = path.join(jobDir, slide.imagePath)
      if (!fs.existsSync(pngPath)) continue
      const publicId = `${job.id}/slide_${String(slide.id).padStart(2, '0')}`
      const imageUrl = await convertAndUpload(pngPath, publicId)

      const resp = await fetch(`${baseUrl}/${resolvedUserId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image_url: imageUrl,
          is_carousel_item: true,
          access_token: accessToken,
        }),
      })
      const data = await resp.json() as { id?: string; error?: { message: string } }
      console.log(`[Publisher/Reel] Image child ${slide.id} response: ${JSON.stringify(data)}`)
      if (!data.id) throw new Error(`Failed to create image container for slide ${slide.id}: ${data.error?.message}`)
      containerIds.push(data.id)
      await waitForContainer(data.id, `ImageChild[${slide.id}]`)
    }
  }

  // Parent carousel container
  const carouselResp = await fetch(`${baseUrl}/${resolvedUserId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_type: 'CAROUSEL',
      children: containerIds,
      caption: captionText,
      access_token: accessToken,
    }),
  })
  const carousel = await carouselResp.json() as { id?: string; error?: { message: string } }
  console.log(`[Publisher/Reel] Carousel container response: ${JSON.stringify(carousel)}`)
  if (!carousel.id) throw new Error(`Failed to create reel carousel container: ${carousel.error?.message}`)
  await waitForContainer(carousel.id, 'ReelCarousel')

  // Publish
  const publishResp = await fetch(`${baseUrl}/${resolvedUserId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: carousel.id, access_token: accessToken }),
  })
  const published = await publishResp.json() as { id?: string; error?: { message: string } }
  console.log(`[Publisher/Reel] media_publish response: ${JSON.stringify(published)}`)
  if (!published.id) throw new Error(`Failed to publish reel carousel: ${published.error?.message}`)

  const postUrl = await fetchPermalink(baseUrl, published.id, accessToken)

  return {
    postId: published.id,
    postUrl,
    publishedAt: new Date().toISOString(),
  }
}

// ── Instagram Motion Deck (single REELS video) ────────────────────────────────

async function uploadVideoToCloudinary(videoPath: string, publicId: string): Promise<string> {
  const result = await cloudinary.uploader.upload(videoPath, {
    public_id: publicId,
    resource_type: 'video',
    overwrite: true,
    folder: 'pix60',
  })
  return result.secure_url
}

async function publishMotionDeckToInstagram(
  igUserId: string,
  accessToken: string,
  job: Job,
  captionText: string,
): Promise<PublishResultPublished> {
  const baseUrl = `https://graph.instagram.com/v21.0`

  // Resolve real IG user_id via /me (same as image carousel / reel)
  const meResp = await fetch(`${baseUrl}/me?fields=user_id,username&access_token=${accessToken}`)
  const me = await meResp.json() as { user_id?: string; username?: string; error?: { message: string } }
  console.log(`[Publisher/MotionDeck] /me response: ${JSON.stringify(me)}`)
  if (!me.user_id) throw new Error(`Cannot resolve IG user_id: ${me.error?.message}`)
  const resolvedUserId = me.user_id

  async function waitForContainer(containerId: string, label: string, maxAttempts = 100): Promise<void> {
    const intervalMs = 3000
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await new Promise(r => setTimeout(r, intervalMs))
      const pollResp = await fetch(
        `${baseUrl}/${containerId}?fields=status_code,status&access_token=${accessToken}`
      )
      const poll = await pollResp.json() as { status_code?: string; status?: string; error?: { message: string } }
      console.log(`[Publisher/MotionDeck] ${label} poll #${attempt}: ${JSON.stringify(poll)}`)
      if (poll.status_code === 'FINISHED') return
      if (poll.status_code === 'ERROR' || poll.status_code === 'EXPIRED') {
        throw new Error(`${label} container ${containerId} failed: ${poll.status_code}`)
      }
    }
    throw new Error(`${label} container ${containerId} did not reach FINISHED after ${maxAttempts} polls`)
  }

  if (!job.finalVideoPath || !fs.existsSync(job.finalVideoPath)) {
    throw new Error('[Publisher/MotionDeck] finalVideoPath missing or file does not exist')
  }

  const videoUrl = await uploadVideoToCloudinary(job.finalVideoPath, `${job.id}/motion-deck`)
  console.log(`[Publisher/MotionDeck] Uploaded video: ${videoUrl}`)

  const resp = await fetch(`${baseUrl}/${resolvedUserId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      media_type: 'REELS',
      video_url: videoUrl,
      caption: captionText,
      access_token: accessToken,
    }),
  })
  const data = await resp.json() as { id?: string; error?: { message: string } }
  console.log(`[Publisher/MotionDeck] Container response: ${JSON.stringify(data)}`)
  if (!data.id) throw new Error(`Failed to create REELS container: ${data.error?.message}`)
  await waitForContainer(data.id, 'MotionDeck')

  const publishResp = await fetch(`${baseUrl}/${resolvedUserId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: data.id, access_token: accessToken }),
  })
  const published = await publishResp.json() as { id?: string; error?: { message: string } }
  console.log(`[Publisher/MotionDeck] media_publish response: ${JSON.stringify(published)}`)
  if (!published.id) throw new Error(`Failed to publish motion deck: ${published.error?.message}`)

  const postUrl = await fetchPermalink(baseUrl, published.id, accessToken)

  return {
    postId: published.id,
    postUrl,
    publishedAt: new Date().toISOString(),
  }
}

// ── Main agent ────────────────────────────────────────────────────────────────

export async function runPublisher(job: Job): Promise<Partial<Job>> {
  console.log('[Publisher] Starting publisher agent')

  // First, before simulation or any upload: throws SafetyBlockError on unsafe text.
  assertJobSafe(job)

  const igUserId   = getKey('META_IG_USER_ID')
  const accessToken = getKey('META_ACCESS_TOKEN')

  const captionText = readJobFile(job.id, 'caption.txt') ?? ''

  if (!igUserId || !accessToken || process.env.SKIP_PUBLISH === 'true') {
    console.log('[Publisher] Skipping real publish — simulating')
    console.log('[Publisher] Would publish:')
    console.log(`  Topic: ${job.topic}`)
    console.log(`  Slides: ${job.slides?.length ?? 0}`)
    console.log(`  Caption: ${captionText.slice(0, 100)}...`)

    const publishResult: PublishResult = {
      postId: `sim_${job.id}_${Date.now()}`,
      postUrl: '',
      publishedAt: new Date().toISOString(),
      simulated: true,
    }

    const updatedJob: Partial<Job> = { publishResult, status: 'done', completedAt: new Date().toISOString(), error: null }
    writeJob({ ...job, ...updatedJob })
    return updatedJob
  }

  // Validate Cloudinary config
  if (!hasCloudinary()) {
    throw new Error(
      '[Publisher] Set CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET in Settings → Publishing. ' +
      'Required to upload slides for Instagram.'
    )
  }

  configureCloudinary()

  // Resolve local PNG paths
  const jobDir = getJobDir(job.id)
  const slides = job.slides ?? []
  const pngPaths = slides
    .map(s => s.imagePath ? path.join(jobDir, s.imagePath) : null)
    .filter((p): p is string => p !== null && fs.existsSync(p))

  // ── Reel Carousel: mixed image + video publish ───────────────────────────
  // publishReelToInstagram handles its own PNG→JPEG conversion for image slides,
  // so skip the image-only loop below.
  if (job.format === 'reel') {
    console.log('[Publisher] Publishing Reel Carousel (mixed image+video) to Instagram…')
    const publishResult = await publishReelToInstagram(igUserId, accessToken, job, captionText)
    console.log(`[Publisher/Reel] Published successfully: ${publishResult.postUrl}`)
    const updatedJob: Partial<Job> = {
      publishResult,
      status: 'done',
      completedAt: new Date().toISOString(),
      error: null,
    }
    writeJob({ ...job, ...updatedJob })
    return updatedJob
  }

  if (job.format === 'motion_deck') {
    console.log('[Publisher] Publishing Motion Deck (REELS) to Instagram…')
    const publishResult = await publishMotionDeckToInstagram(igUserId, accessToken, job, captionText)
    console.log(`[Publisher/MotionDeck] Published successfully: ${publishResult.postUrl}`)
    const updatedJob: Partial<Job> = {
      publishResult,
      status: 'done',
      completedAt: new Date().toISOString(),
      error: null,
    }
    writeJob({ ...job, ...updatedJob })
    return updatedJob
  }

  // ── Standard image-only Carousel ─────────────────────────────────────────
  if (pngPaths.length === 0) {
    throw new Error('[Publisher] No slide PNG files found on disk — generate slides first')
  }

  console.log(`[Publisher] Converting + uploading ${pngPaths.length} slides to Cloudinary…`)

  // Convert each PNG to JPEG and upload
  const imageUrls: string[] = []
  for (let i = 0; i < pngPaths.length; i++) {
    const publicId = `${job.id}/slide_${String(i + 1).padStart(2, '0')}`
    const url = await convertAndUpload(pngPaths[i], publicId)
    console.log(`[Publisher] Uploaded slide ${i + 1}: ${url}`)
    imageUrls.push(url)
  }

  console.log(`[Publisher] Publishing ${imageUrls.length}-slide carousel to Instagram…`)

  const publishResult = await publishToInstagram(igUserId, accessToken, imageUrls, captionText)

  console.log(`[Publisher] Published successfully: ${publishResult.postUrl}`)

  const updatedJob: Partial<Job> = {
    publishResult,
    status: 'done',
    completedAt: new Date().toISOString(),
    error: null,
  }
  writeJob({ ...job, ...updatedJob })
  return updatedJob
}
