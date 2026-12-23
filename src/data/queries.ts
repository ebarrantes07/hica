import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useObjectUrl } from '../hooks'
import { getSavedPdf } from '../lib/savedPdf'
import * as api from './api'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
  },
})

export const keys = {
  catalog: (t: api.CatalogName) => ['catalog', t] as const,
  claims: ['claims'] as const,
  /** Under 'claims' so that refreshing the list refreshes it too. */
  allItems: ['claims', 'items'] as const,
  claim: (id: string) => ['claim', id] as const,
  items: (id: string) => ['claim', id, 'items'] as const,
  pages: (id: string) => ['claim', id, 'pages'] as const,
  exports: (id: string) => ['claim', id, 'exports'] as const,
  savedPdf: (id: string) => ['claim', id, 'pdf'] as const,
  history: (id: string) => ['claim', id, 'history'] as const,
  blob: (path: string) => ['blob', path] as const,
}

export const useCatalog = <K extends api.CatalogName>(t: K) =>
  useQuery({ queryKey: keys.catalog(t), queryFn: () => api.listCatalog(t) })

export const useClaims = () => useQuery({ queryKey: keys.claims, queryFn: api.listClaims })
export const useAllItems = () => useQuery({ queryKey: keys.allItems, queryFn: api.listAllItems })
export const useClaim = (id: string) => useQuery({ queryKey: keys.claim(id), queryFn: () => api.getClaim(id) })
export const useItems = (id: string) => useQuery({ queryKey: keys.items(id), queryFn: () => api.listItems(id) })
export const usePages = (id: string) => useQuery({ queryKey: keys.pages(id), queryFn: () => api.listPages(id) })
export const useExports = (id: string) => useQuery({ queryKey: keys.exports(id), queryFn: () => api.listExports(id) })
export const useSavedPdf = (id: string) => useQuery({ queryKey: keys.savedPdf(id), queryFn: () => getSavedPdf(id) })
export const useStatusHistory = (id: string) =>
  useQuery({ queryKey: keys.history(id), queryFn: () => api.listStatusHistory(id) })

/** A file in Storage (served from the local cache when possible). */
export const useBlob = (path: string | null | undefined) =>
  useQuery({
    queryKey: keys.blob(path ?? ''),
    queryFn: () => api.getBlob(path!),
    enabled: !!path,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  })

export const useStorageUrl = (path: string | null | undefined): string | undefined => useObjectUrl(useBlob(path).data)

/** Refreshes everything that depends on a claim (and the list). */
export function useRefreshClaim(claimId: string) {
  const qc = useQueryClient()
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: keys.claim(claimId) }),
    qc.invalidateQueries({ queryKey: keys.claims }),
  ])
}
