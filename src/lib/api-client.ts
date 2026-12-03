import type { Job, Pipeline, Profile, DeckOverrides, ReelSlot } from './schemas'
import type { AnalyticsSnapshot } from './analytics'
import type { EvalScore, EvalSummary, SafetyReport } from './eval-types'
import type { ScoutResult } from './scout'

export interface PipelineResponse {
  pipeline: Pipeline
  activeJob: Job | null
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? data.message ?? `HTTP ${res.status}`)
  return data as T
}

export const api = {
  // Pipeline
  getPipeline: () => apiFetch<PipelineResponse>('/api/pipeline'),
  runNow: () => apiFetch<{ jobId: string }>('/api/pipeline/run', { method: 'POST' }),
  stopSchedule: (action: 'stop' | 'resume') =>
    apiFetch('/api/pipeline/stop', { method: 'POST', body: JSON.stringify({ action }) }),
  archiveJob: () =>
    apiFetch<{ archived: boolean; jobId: string }>('/api/pipeline/archive', { method: 'POST' }),

  // Schedule
  getSchedule: () => apiFetch('/api/schedule'),
  updateSchedule: (time: string, endTime?: string) =>
    apiFetch('/api/schedule', { method: 'POST', body: JSON.stringify({ time, endTime }) }),

  // Jobs
  listJobs: () => apiFetch<{ jobs: Job[] }>('/api/jobs'),
  getJob: (id: string) => apiFetch<{ job: Job }>(`/api/jobs/${id}`),
  deleteJob: (id: string) => apiFetch<{ deleted: boolean; jobId: string }>(`/api/jobs/${id}`, { method: 'DELETE' }),

  // Gates
  approveGate: (gate: number, data: {
    jobId?: string              // explicit job ID for non-active jobs (e.g. parked reel)
    selectedTopicId?: number
    selectedScriptId?: number
    format?: 'carousel' | 'reel' | 'motion_deck'
    reelTemplate?: string
    reelSlots?: ReelSlot[]
    motionTemplateId?: string
  }) =>
    apiFetch(`/api/gate/${gate}/approve`, { method: 'POST', body: JSON.stringify(data) }),
  rejectGate: (gate: number) =>
    apiFetch(`/api/gate/${gate}/reject`, { method: 'POST', body: JSON.stringify({}) }),

  // Slide editing
  editSlide: (jobId: string, slideId: number, data: { title?: string; copy?: string; imagePath?: string | null; background?: string | null }) =>
    apiFetch(`/api/jobs/${jobId}/slides/${slideId}`, { method: 'PUT', body: JSON.stringify(data) }),
  regenerateSlide: (jobId: string, slideId: number, prompt: string) =>
    apiFetch(`/api/jobs/${jobId}/slides/${slideId}/regenerate`, { method: 'POST', body: JSON.stringify({ prompt }) }),

  // Caption editing
  editCaption: (jobId: string, data: { caption?: string; hashtags?: string[] }) =>
    apiFetch(`/api/jobs/${jobId}/caption`, { method: 'PUT', body: JSON.stringify(data) }),

  // Motion Deck scene editing
  editScene: (jobId: string, sceneId: number, data: { narration?: string; content?: Record<string, string> }) =>
    apiFetch(`/api/jobs/${jobId}/scenes/${sceneId}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Slide management (carousel)
  addSlide: (jobId: string, data?: { type?: 'hook' | 'content' | 'cta'; title?: string; copy?: string }) =>
    apiFetch(`/api/jobs/${jobId}/slides`, { method: 'POST', body: JSON.stringify(data ?? {}) }),
  deleteSlide: (jobId: string, slideId: number) =>
    apiFetch(`/api/jobs/${jobId}/slides/${slideId}`, { method: 'DELETE' }),
  refineSlide: (jobId: string, slideId: number, prompt: string) =>
    apiFetch(`/api/jobs/${jobId}/slides/refine`, { method: 'POST', body: JSON.stringify({ prompt, slideId }) }),
  refineDeck: (jobId: string, prompt: string) =>
    apiFetch(`/api/jobs/${jobId}/slides/refine`, { method: 'POST', body: JSON.stringify({ prompt }) }),

  // Asset manifest
  getAssets: (jobId: string) => apiFetch(`/api/jobs/${jobId}/assets`),

  // Asset upload (multipart)
  uploadAsset: async (jobId: string, file: File, targetPath?: string) => {
    const form = new FormData()
    form.append('file', file)
    if (targetPath) form.append('path', targetPath)
    const res = await fetch(`/api/jobs/${jobId}/assets/upload`, { method: 'POST', body: form })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
    return data as { path: string; size: number }
  },

  // Agent config
  listAgents: () => apiFetch('/api/agents'),
  getAgent: (id: string) => apiFetch(`/api/agents/${id}`),
  updateAgent: (id: string, config: Record<string, string>) =>
    apiFetch(`/api/agents/${id}`, { method: 'PUT', body: JSON.stringify(config) }),

  // File URL helper (not a fetch — just builds URL)
  fileUrl: (jobId: string, relativePath: string) =>
    `/api/jobs/${jobId}/files/${relativePath}`,
  // Motion deck's finalVideoPath is an absolute filesystem path, not one relative
  // to the job dir — it's resolved server-side from the job record, not via fileUrl.
  videoUrl: (jobId: string) => `/api/jobs/${jobId}/video`,

  // Rerun & overrides
  rerunStage: (jobId: string, stage: number, instruction?: string) =>
    apiFetch(`/api/jobs/${jobId}/rerun`, { method: 'POST', body: JSON.stringify({ stage, instruction }) }),
  getDeckOverrides: (jobId: string) =>
    apiFetch<DeckOverrides>(`/api/jobs/${jobId}/carousel-overrides`),
  saveDeckOverrides: (jobId: string, overrides: DeckOverrides) =>
    apiFetch(`/api/jobs/${jobId}/carousel-overrides`, { method: 'PUT', body: JSON.stringify(overrides) }),
  updateJob: (jobId: string, patch: Record<string, unknown>) =>
    apiFetch(`/api/jobs/${jobId}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  // Topics
  promoteTopic: (topic: {
    title: string
    evidence: string
    score: number
    format?: 'carousel' | 'reel' | 'motion_deck'
    reelTemplate?: string
    reelSlots?: ReelSlot[]
    motionTemplateId?: string
    userImageUrls?: string[]
    deckPattern?: string
    angle?: 'personal-story' | 'how-to' | 'myth-busting' | 'performance-review'
  }) =>
    apiFetch<{ jobId: string }>('/api/topics/promote', { method: 'POST', body: JSON.stringify(topic) }),

  // Pre-job image upload — uploads to Cloudinary, returns public URL
  uploadImage: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/upload-image', { method: 'POST', body: form })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
    return data as { url: string }
  },

  // Reel clip upload (multipart — pushes MP4 to Cloudinary, returns persisted URL)
  uploadClip: async (jobId: string, file: File, durationSec: number) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('durationSec', String(durationSec))
    const res = await fetch(`/api/jobs/${jobId}/upload-clip`, { method: 'POST', body: fd, signal: AbortSignal.timeout(120_000) })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
    return data as { clipUrl: string; durationSec: number }
  },
  searchTopic: (prompt: string) =>
    apiFetch<{ results: ScoutResult[] }>(
      '/api/topics/search', { method: 'POST', body: JSON.stringify({ prompt }) }
    ),
  suggestDeckPattern: (brief: string) =>
    apiFetch<{ pattern: string; rationale: string }>(
      '/api/suggest-deck-pattern', { method: 'POST', body: JSON.stringify({ brief }) }
    ),

  // Reel Carousel
  getReelSlots: (jobId: string) =>
    apiFetch<{ slots: ReelSlot[] }>(`/api/jobs/${jobId}/reel-slots`),
  saveReelSlots: (jobId: string, slots: ReelSlot[]) =>
    apiFetch(`/api/jobs/${jobId}/reel-slots`, { method: 'PUT', body: JSON.stringify({ slots }) }),
  regenerateClip: (jobId: string, slideId: number) =>
    apiFetch<{ slot: ReelSlot }>(`/api/jobs/${jobId}/regenerate-clip`, { method: 'POST', body: JSON.stringify({ slideId }) }),

  // LinkedIn publish
  publishToLinkedIn: (jobId: string) =>
    apiFetch<{ linkedInResult: { postId: string; postUrl: string; publishedAt: string } }>(
      `/api/jobs/${jobId}/publish-linkedin`, { method: 'POST' }
    ),

  // Post safety
  getSafety: (jobId: string) => apiFetch<SafetyReport>(`/api/jobs/${jobId}/safety`),
  confirmSafety: (jobId: string, hash: string) =>
    apiFetch<SafetyReport>(`/api/jobs/${jobId}/safety`, { method: 'POST', body: JSON.stringify({ hash }) }),

  // Analytics
  listAnalytics: () =>
    apiFetch<{
      entries: { job: Job; latestSnapshot: AnalyticsSnapshot | null; evalScore: EvalScore | null; safety: SafetyReport | null }[]
      evalSummary: EvalSummary
    }>('/api/analytics'),
  refreshAnalytics: (jobId: string) =>
    apiFetch<{ snapshot: AnalyticsSnapshot }>(`/api/analytics/${jobId}/refresh`, { method: 'POST' }),
  getAnalyticsHistory: (jobId: string) =>
    apiFetch<{ snapshots: AnalyticsSnapshot[] }>(`/api/analytics/${jobId}`),

  // Profile
  getProfile: () => apiFetch<Profile>('/api/profile'),
  updateProfile: (profile: Profile) =>
    apiFetch<Profile>('/api/profile', { method: 'PUT', body: JSON.stringify(profile) }),
  uploadLogo: async (file: File) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/profile/logo', { method: 'POST', body: form })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
    return data as { path: string }
  },
}
