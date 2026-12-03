import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { readJobForUser } from '@/lib/state'
import { getJobDir, readJobFile, listJobImages, listLibraryImages } from '@/lib/workspace'
import { getCurrentUserId } from '@/lib/auth'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

    const jobDir = getJobDir(id)

    // Topic brief
    const briefRaw = readJobFile(id, 'assets/topic_brief.json')
    const topicBrief = briefRaw ? JSON.parse(briefRaw) : null

    // Brand assets (check which exist)
    const brandFiles = ['assets/brand/pix60_logo.svg', 'assets/brand/pix60_wordmark.svg']
    const brand = brandFiles
      .filter(f => fs.existsSync(path.join(jobDir, f)))
      .map(f => ({
        name: path.basename(f),
        path: f,
        type: 'svg' as const,
      }))

    // Content sources
    const sourcesRaw = readJobFile(id, 'assets/content/sources.json')
    const sources: Array<{
      id: number; claim: string; source: string
      sourceType: string; url: string; freshness: string; engagementSignal: string
    }> = sourcesRaw ? JSON.parse(sourcesRaw) : []

    // Images in this job
    const jobImages = listJobImages(id)

    // Images from shared library (available to all jobs)
    const libraryImages = listLibraryImages()

    return NextResponse.json({
      topic: topicBrief ?? {
        title: job.topic,
        score: job.topics?.find(t => t.id === job.selectedTopicId)?.score ?? 0,
        evidence: job.topics?.find(t => t.id === job.selectedTopicId)?.evidence ?? '',
      },
      brand,
      sources,
      images: jobImages,
      libraryImages,
    })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
