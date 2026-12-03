/**
 * Blog title image: one AI picture per post, stored on Cloudinary and saved into
 * blog_posts.cover_image_url. NEVER throws: a failed image must not break drafting or publishing.
 * (Does not import pipeline.ts: pipeline imports this file.)
 */
import { and, eq, isNull } from 'drizzle-orm'
import { v2 as cloudinary } from 'cloudinary'
import { db } from '../db/client'
import { blogPosts } from '../db/schema'
import { readProfile } from '../state'
import { buildCoverPrompt } from './cover-prompt'
import { getKey, hasCloudinary, cloudinaryCreds } from '../keys'

export interface CoverResult {
  url: string
  alt: string
}

function cloudinaryReady(): boolean {
  return hasCloudinary()
}

async function uploadPng(buffer: Buffer, postId: string): Promise<string> {
  cloudinary.config(cloudinaryCreds())
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { public_id: `cover-${Date.now()}`, resource_type: 'image', folder: `pix60/blog/${postId}`, overwrite: true },
      (error, result) => {
        if (error || !result) reject(error ?? new Error('No result from Cloudinary'))
        else resolve(result.secure_url)
      },
    )
    stream.end(buffer)
  })
}

/** Generate + save the title image. Returns null (and logs) on any failure. */
export async function generateCover(
  userId: string,
  postId: string,
  opts: { overwrite?: boolean } = {},
): Promise<CoverResult | null> {
  try {
    const openaiKey = getKey('OPENAI_API_KEY')
    if (!openaiKey || !cloudinaryReady()) {
      console.warn('[Blog cover] skipped: OpenAI or Cloudinary key not set in Settings')
      return null
    }

    const [post] = await db
      .select({ title: blogPosts.title, keyword: blogPosts.keyword, coverAlt: blogPosts.coverAlt, coverImageUrl: blogPosts.coverImageUrl })
      .from(blogPosts)
      .where(and(eq(blogPosts.id, postId), eq(blogPosts.userId, userId)))
      .limit(1)
    if (!post?.title) return null
    // Background runs never replace an image the user (or an earlier run) already set.
    if (post.coverImageUrl && !opts.overwrite) return null

    let tone = ''
    let accent = ''
    try {
      const p = readProfile(userId)
      tone = p.tone || ''
      accent = p.accentColor || ''
    } catch {
      // unreadable profile -> generic prompt
    }

    const prompt = buildCoverPrompt({ title: post.title, keyword: post.keyword ?? '', brandTone: tone, accentColor: accent })

    const resp = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-image-1', prompt, n: 1, size: '1536x1024', quality: 'medium' }),
    })
    if (!resp.ok) {
      console.error('[Blog cover] OpenAI error', resp.status, (await resp.text()).slice(0, 200))
      return null
    }
    const data = (await resp.json()) as { data?: { b64_json?: string }[] }
    const b64 = data.data?.[0]?.b64_json
    if (!b64) {
      console.error('[Blog cover] OpenAI returned no image')
      return null
    }

    const url = await uploadPng(Buffer.from(b64, 'base64'), postId)
    const alt = post.coverAlt?.trim() || post.title
    // Re-check at write time: the user may have uploaded their own image while this one rendered.
    const saved = await db
      .update(blogPosts)
      .set({ coverImageUrl: url, coverAlt: alt, updatedAt: new Date() })
      .where(and(
        eq(blogPosts.id, postId),
        eq(blogPosts.userId, userId),
        opts.overwrite ? undefined : isNull(blogPosts.coverImageUrl),
      ))
      .returning({ id: blogPosts.id })
    return saved.length > 0 ? { url, alt } : null
  } catch (err) {
    console.error('[Blog cover] failed:', err instanceof Error ? err.message : err)
    return null
  }
}
