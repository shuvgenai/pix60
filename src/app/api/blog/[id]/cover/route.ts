import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUserId } from '@/lib/auth'
import { getPost } from '@/lib/blog/pipeline'
import { generateCover } from '@/lib/blog/cover'

/** POST -> (re)generate this post's title image. Owner only. Costs one image-generation call. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = await getCurrentUserId()
  const post = await getPost(userId, id)
  if (!post) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!post.title) return NextResponse.json({ error: 'This post has no title yet.' }, { status: 400 })

  const cover = await generateCover(userId, id, { overwrite: true })
  if (!cover) {
    return NextResponse.json({ error: 'Image generation failed. Check OPENAI_API_KEY and Cloudinary settings, then try again.' }, { status: 502 })
  }
  return NextResponse.json({ coverImageUrl: cover.url, coverAlt: cover.alt })
}
