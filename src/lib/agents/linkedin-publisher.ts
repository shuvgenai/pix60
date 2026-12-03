/**
 * LinkedIn Publisher — posts approved carousel as a native multi-image post.
 * Requires: LINKEDIN_ACCESS_TOKEN, LINKEDIN_PERSON_URN
 * Upload flow per slide: initializeUpload → PUT raw JPEG bytes → collect image URN
 * Then POST /rest/posts with multiImage content.
 */

import fs from 'fs'
import path from 'path'
import sharp from 'sharp'
import { Job } from '../schemas'
import { writeJob } from '../state'
import { getJobDir } from '../workspace'
import { assertJobSafe } from '../safety-gate'
import { getKey } from '../keys'

const LI_VERSION = '202606'
const LI_BASE = 'https://api.linkedin.com'

// ── Step 1: Register upload, get presigned URL + image URN ───────────────────

async function initializeImageUpload(
  token: string,
  ownerUrn: string
): Promise<{ uploadUrl: string; imageUrn: string }> {
  const res = await fetch(`${LI_BASE}/rest/images?action=initializeUpload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': LI_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      initializeUploadRequest: { owner: ownerUrn },
    }),
  })

  const data = await res.json() as {
    value?: { uploadUrl: string; image: string; uploadUrlExpiresAt: number }
    message?: string
    status?: number
  }

  if (!data.value?.uploadUrl) {
    throw new Error(`[LinkedIn] initializeUpload failed (${res.status}): ${JSON.stringify(data)}`)
  }

  return { uploadUrl: data.value.uploadUrl, imageUrn: data.value.image }
}

// ── Step 2: PUT raw JPEG bytes to presigned URL (no auth header) ─────────────

async function uploadImageBytes(uploadUrl: string, jpegBuffer: Buffer): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: new Uint8Array(jpegBuffer),
  })
  if (!res.ok) {
    throw new Error(`[LinkedIn] Image PUT failed (${res.status}): ${await res.text()}`)
  }
}

// ── Step 3: Create multi-image post ─────────────────────────────────────────

async function createMultiImagePost(
  token: string,
  authorUrn: string,
  imageUrns: string[],
  caption: string
): Promise<string> {
  const res = await fetch(`${LI_BASE}/rest/posts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': LI_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      author: authorUrn,
      commentary: caption,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
      content: {
        multiImage: {
          images: imageUrns.map((id, i) => ({ id, altText: `Slide ${i + 1}` })),
        },
      },
    }),
  })

  if (res.status !== 201) {
    const body = await res.text()
    throw new Error(`[LinkedIn] POST /rest/posts failed (${res.status}): ${body}`)
  }

  const postId = res.headers.get('x-restli-id')
  if (!postId) throw new Error('[LinkedIn] No x-restli-id in response headers')
  return postId
}

// ── Main export ──────────────────────────────────────────────────────────────

export async function publishToLinkedIn(
  job: Job
): Promise<{ postId: string; postUrl: string; publishedAt: string }> {
  assertJobSafe(job)

  const token    = getKey('LINKEDIN_ACCESS_TOKEN')
  const authorUrn = getKey('LINKEDIN_PERSON_URN')

  if (!token)     throw new Error('[LinkedIn] Set LINKEDIN_ACCESS_TOKEN in Settings → Publishing')
  if (!authorUrn) throw new Error('[LinkedIn] Set LINKEDIN_PERSON_URN in Settings → Publishing')

  const jobDir  = getJobDir(job.id)
  const slides  = job.slides ?? []
  const pngPaths = slides
    .map(s => s.imagePath ? path.join(jobDir, s.imagePath) : null)
    .filter((p): p is string => p !== null && fs.existsSync(p))

  if (pngPaths.length < 2) {
    throw new Error(
      `[LinkedIn] Multi-image requires at least 2 slides; found ${pngPaths.length}. ` +
      'Generate slides first.'
    )
  }
  if (pngPaths.length > 20) {
    throw new Error(`[LinkedIn] Multi-image max is 20 slides; found ${pngPaths.length}`)
  }

  // Read caption from file (same source Instagram uses)
  const captionFile = path.join(jobDir, 'caption.txt')
  const caption = fs.existsSync(captionFile)
    ? fs.readFileSync(captionFile, 'utf8').trim().replace(/\*([^*]+)\*/g, '$1')
    : ''

  console.log(`[LinkedIn] Uploading ${pngPaths.length} slides…`)

  const imageUrns: string[] = []
  for (let i = 0; i < pngPaths.length; i++) {
    const jpegBuffer = await sharp(pngPaths[i]).jpeg({ quality: 92 }).toBuffer()
    const { uploadUrl, imageUrn } = await initializeImageUpload(token, authorUrn)
    await uploadImageBytes(uploadUrl, jpegBuffer)
    imageUrns.push(imageUrn)
    console.log(`[LinkedIn] Slide ${i + 1} uploaded (urn: ${imageUrn})`)
  }

  console.log('[LinkedIn] Creating multi-image post…')
  const postId = await createMultiImagePost(token, authorUrn, imageUrns, caption)

  const postUrl     = `https://www.linkedin.com/feed/update/${encodeURIComponent(postId)}/`
  const publishedAt = new Date().toISOString()

  console.log(`[LinkedIn] Published — post ID: ${postId}`)

  const linkedInResult = { postId, postUrl, publishedAt }
  writeJob({ ...job, linkedInResult, linkedInError: null })

  return linkedInResult
}

// ── Motion Deck video publish (greenfield — additive, does not touch the
// image multi-post path above) ────────────────────────────────────────────
// Upload flow per LinkedIn Video API: initializeUpload → PUT each byte-range
// chunk to its own presigned URL, collecting the ETag per part → finalizeUpload
// with the ordered part ETags → poll GET /rest/videos/{urn} until AVAILABLE →
// POST /rest/posts with content.media referencing the video URN.

interface VideoUploadInstruction {
  uploadUrl: string
  firstByte: number
  lastByte: number
}

// ── Step 1: Register upload, get presigned chunk URLs + video URN ────────────

async function initializeVideoUpload(
  token: string,
  ownerUrn: string,
  fileSizeBytes: number
): Promise<{ uploadInstructions: VideoUploadInstruction[]; videoUrn: string; uploadToken: string }> {
  const res = await fetch(`${LI_BASE}/rest/videos?action=initializeUpload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': LI_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      initializeUploadRequest: {
        owner: ownerUrn,
        fileSizeBytes,
        uploadCaptions: false,
        uploadThumbnail: false,
      },
    }),
  })

  const data = await res.json() as {
    value?: { uploadInstructions: VideoUploadInstruction[]; video: string; uploadToken: string }
    message?: string
    status?: number
  }

  if (!data.value?.uploadInstructions?.length || !data.value.video) {
    throw new Error(`[LinkedIn] Video initializeUpload failed (${res.status}): ${JSON.stringify(data)}`)
  }

  return {
    uploadInstructions: data.value.uploadInstructions,
    videoUrn: data.value.video,
    uploadToken: data.value.uploadToken,
  }
}

// ── Step 2: PUT each byte-range chunk, collecting ETags in part order ────────

async function uploadVideoBytes(
  instructions: VideoUploadInstruction[],
  videoBuffer: Buffer
): Promise<string[]> {
  const uploadedPartIds: string[] = []

  for (let i = 0; i < instructions.length; i++) {
    const { uploadUrl, firstByte, lastByte } = instructions[i]
    const chunk = videoBuffer.subarray(firstByte, lastByte + 1)

    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(chunk),
    })
    if (!res.ok) {
      throw new Error(`[LinkedIn] Video chunk ${i + 1}/${instructions.length} PUT failed (${res.status}): ${await res.text()}`)
    }

    const etag = res.headers.get('etag')
    if (!etag) throw new Error(`[LinkedIn] Video chunk ${i + 1}/${instructions.length} PUT succeeded but no ETag header returned`)
    uploadedPartIds.push(etag)
    console.log(`[LinkedIn] Video chunk ${i + 1}/${instructions.length} uploaded (etag: ${etag})`)
  }

  return uploadedPartIds
}

// ── Step 3: Finalize upload with ordered part ETags ───────────────────────────

async function finalizeVideoUpload(
  token: string,
  videoUrn: string,
  uploadToken: string,
  uploadedPartIds: string[]
): Promise<void> {
  const res = await fetch(`${LI_BASE}/rest/videos?action=finalizeUpload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': LI_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      finalizeUploadRequest: {
        video: videoUrn,
        uploadToken,
        uploadedPartIds,
      },
    }),
  })
  if (!res.ok) {
    throw new Error(`[LinkedIn] Video finalizeUpload failed (${res.status}): ${await res.text()}`)
  }
}

// ── Step 4: Poll processing status until AVAILABLE — explicit timeout,
// never hang. Same discipline as Meta VIDEO child polling (100 × 3s = 5 min). ──

async function pollVideoStatus(token: string, videoUrn: string): Promise<void> {
  const maxAttempts = 100
  const intervalMs = 3000
  const encodedUrn = encodeURIComponent(videoUrn)

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await new Promise(r => setTimeout(r, intervalMs))
    const res = await fetch(`${LI_BASE}/rest/videos/${encodedUrn}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'LinkedIn-Version': LI_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
      },
    })
    const data = await res.json() as { status?: string }
    console.log(`[LinkedIn] Video ${videoUrn} poll #${attempt}: status=${data.status}`)
    if (data.status === 'AVAILABLE') return
    if (data.status === 'PROCESSING_FAILED') {
      throw new Error(`[LinkedIn] Video ${videoUrn} processing failed`)
    }
  }
  throw new Error(`[LinkedIn] Video ${videoUrn} did not reach AVAILABLE after ${maxAttempts} polls (${(maxAttempts * intervalMs) / 1000}s timeout)`)
}

// ── Step 5: Create single-video post ──────────────────────────────────────────

async function createVideoPost(
  token: string,
  authorUrn: string,
  videoUrn: string,
  caption: string
): Promise<string> {
  const res = await fetch(`${LI_BASE}/rest/posts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': LI_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      author: authorUrn,
      commentary: caption,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
      content: {
        media: { id: videoUrn },
      },
    }),
  })

  if (res.status !== 201) {
    const body = await res.text()
    throw new Error(`[LinkedIn] POST /rest/posts (video) failed (${res.status}): ${body}`)
  }

  const postId = res.headers.get('x-restli-id')
  if (!postId) throw new Error('[LinkedIn] No x-restli-id in response headers')
  return postId
}

// ── Main export — Motion Deck video publish ───────────────────────────────────

export async function publishMotionDeckToLinkedIn(
  job: Job
): Promise<{ postId: string; postUrl: string; publishedAt: string }> {
  assertJobSafe(job)

  const token     = getKey('LINKEDIN_ACCESS_TOKEN')
  const authorUrn = getKey('LINKEDIN_PERSON_URN')

  if (!token)     throw new Error('[LinkedIn] Set LINKEDIN_ACCESS_TOKEN in Settings → Publishing')
  if (!authorUrn) throw new Error('[LinkedIn] Set LINKEDIN_PERSON_URN in Settings → Publishing')

  if (!job.finalVideoPath || !fs.existsSync(job.finalVideoPath)) {
    throw new Error('[LinkedIn] finalVideoPath missing or file does not exist')
  }

  const videoBuffer = fs.readFileSync(job.finalVideoPath)
  const fileSizeBytes = videoBuffer.length

  const jobDir = getJobDir(job.id)
  const captionFile = path.join(jobDir, 'caption.txt')
  const caption = fs.existsSync(captionFile)
    ? fs.readFileSync(captionFile, 'utf8').trim().replace(/\*([^*]+)\*/g, '$1')
    : ''

  console.log(`[LinkedIn] Initializing video upload (${fileSizeBytes} bytes)…`)
  const { uploadInstructions, videoUrn, uploadToken } = await initializeVideoUpload(token, authorUrn, fileSizeBytes)

  console.log(`[LinkedIn] Uploading video in ${uploadInstructions.length} chunk(s)…`)
  const uploadedPartIds = await uploadVideoBytes(uploadInstructions, videoBuffer)

  console.log('[LinkedIn] Finalizing video upload…')
  await finalizeVideoUpload(token, videoUrn, uploadToken, uploadedPartIds)

  console.log('[LinkedIn] Waiting for video processing (AVAILABLE)…')
  await pollVideoStatus(token, videoUrn)

  console.log('[LinkedIn] Creating video post…')
  const postId = await createVideoPost(token, authorUrn, videoUrn, caption)

  const postUrl     = `https://www.linkedin.com/feed/update/${encodeURIComponent(postId)}/`
  const publishedAt = new Date().toISOString()

  console.log(`[LinkedIn] Motion Deck published — post ID: ${postId}`)

  const linkedInResult = { postId, postUrl, publishedAt }
  writeJob({ ...job, linkedInResult, linkedInError: null })

  return linkedInResult
}
