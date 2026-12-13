import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AssetDetail,
  AssetView,
  Comment,
  CreateProjectInput,
  GenerationView,
  ProjectDetail,
  ProjectSummary,
  QueueItem,
  RequestGenerationInput,
  ShotDetail,
} from '@folio/shared'

export class ApiError extends Error {}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch('/api' + path, {
    ...init,
    headers: init?.json !== undefined ? { 'content-type': 'application/json' } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new ApiError(data?.error ?? `${res.status} ${res.statusText}`)
  return data as T
}

export interface AssetQuery {
  shot?: string
  scene?: string
  library?: string
  kind?: string
  status?: string
  rejected?: boolean
}

const qs = (q: AssetQuery) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '' && v !== false) p.set(k, v === true ? '1' : String(v))
  return p.toString()
}

// ---------- queries ----------

export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: () => api<ProjectSummary[]>('/projects') })

export const useProject = (slug: string) =>
  useQuery({ queryKey: ['project', slug], queryFn: () => api<ProjectDetail>(`/projects/${slug}`) })

export const useAssets = (slug: string, q: AssetQuery = {}) =>
  useQuery({ queryKey: ['assets', slug, q], queryFn: () => api<AssetView[]>(`/projects/${slug}/assets?${qs(q)}`) })

export const useAsset = (slug: string, code: string | null) =>
  useQuery({
    queryKey: ['asset', slug, code],
    queryFn: () => api<AssetDetail>(`/projects/${slug}/assets/${code}`),
    enabled: !!code,
  })

export const useShot = (slug: string, code: string) =>
  useQuery({ queryKey: ['shot', slug, code], queryFn: () => api<ShotDetail>(`/projects/${slug}/shots/${encodeURIComponent(code)}`) })

export const useQueue = (slug: string) =>
  useQuery({ queryKey: ['queue', slug], queryFn: () => api<QueueItem[]>(`/projects/${slug}/queue`) })

// ---------- mutations (the live-update stream refreshes views; these just send) ----------

export function useCreateProject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateProjectInput) => api('/projects', { method: 'POST', json: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  })
}

export const useUpdateAsset = (slug: string) =>
  useMutation({
    mutationFn: ({ code, ...patch }: { code: string; status?: string; liked?: boolean; title?: string }) =>
      api<AssetView>(`/projects/${slug}/assets/${code}`, { method: 'PATCH', json: patch }),
  })

export const useAddComment = (slug: string) =>
  useMutation({
    mutationFn: ({ code, ...body }: { code: string; type: 'note' | 'revise'; body: string }) =>
      api<Comment>(`/projects/${slug}/assets/${code}/comments`, { method: 'POST', json: body }),
  })

export const useRequestGeneration = (slug: string) =>
  useMutation({
    mutationFn: (input: RequestGenerationInput) => api<GenerationView[]>(`/projects/${slug}/generations`, { method: 'POST', json: input }),
  })

export const useOpenInApp = (slug: string) =>
  useMutation({
    mutationFn: ({ code, app }: { code: string; app: 'compositor' | 'finder' }) =>
      api(`/projects/${slug}/assets/${code}/open`, { method: 'POST', json: { app } }),
  })

/**
 * Subscribe to the server's event stream. Any write — from this page, another tab, or
 * Claude running `folio register` — refetches the queries on screen. No manual refresh.
 */
export function useLiveUpdates() {
  const qc = useQueryClient()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const source = new EventSource('/api/events')
    source.onmessage = () => {
      clearTimeout(timer)
      timer = setTimeout(() => qc.invalidateQueries(), 120)
    }
    return () => {
      clearTimeout(timer)
      source.close()
    }
  }, [qc])
}
