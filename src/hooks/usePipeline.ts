'use client'

import { useState, useEffect, useCallback } from 'react'
import { api, PipelineResponse } from '@/lib/api-client'
import type { Job, Pipeline } from '@/lib/schemas'

interface UsePipelineResult {
  job: Job | null
  pipeline: Pipeline | null
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
}

export function usePipeline(intervalMs = 3000): UsePipelineResult {
  const [job, setJob] = useState<Job | null>(null)
  const [pipeline, setPipeline] = useState<Pipeline | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    try {
      const data: PipelineResponse = await api.getPipeline()
      setJob(data.activeJob)
      setPipeline(data.pipeline)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pipeline')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refetch()
    const id = setInterval(refetch, intervalMs)
    return () => clearInterval(id)
  }, [refetch, intervalMs])

  return { job, pipeline, loading, error, refetch }
}

export function useJobList() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)

  const refetch = useCallback(async () => {
    try {
      const data = await api.listJobs()
      setJobs(data.jobs)
    } catch {
      setJobs([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refetch() }, [refetch])

  return { jobs, loading, refetch }
}

export function useJobBoard(intervalMs = 2000) {
  const [jobs, setJobs] = useState<Job[]>([])
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const refetch = useCallback(async () => {
    try {
      const [jobsData, pipelineData] = await Promise.all([
        api.listJobs(),
        api.getPipeline(),
      ])
      const sorted = [...jobsData.jobs].sort((a, b) => b.date.localeCompare(a.date))
      setJobs(sorted)
      setActiveJobId(pipelineData.pipeline.activeJobId)
    } catch {
      // silent on transient errors
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refetch()
    const id = setInterval(refetch, intervalMs)
    return () => clearInterval(id)
  }, [refetch, intervalMs])

  return { jobs, activeJobId, loading, refetch }
}
