import Dexie, { type EntityTable } from 'dexie'
import type { PageCategory, PageEdit } from './data/types'

/**
 * Local IndexedDB. Since phase 1 the data lives in Supabase; locally we only keep
 * - `blobs`: a cache of files downloaded from / uploaded to Storage, keyed by their path
 *   (paths never change content, so the cache never goes stale), and
 * - `claims`/`pages`: claims made with the first offline prototype, kept until they are
 *   uploaded with "Subir a la nube".
 */

export type LegacyStatus = 'borrador' | 'presentado' | 'en_tramite' | 'pagado' | 'rechazado'

export interface LegacyClaim {
  id: string
  title: string
  patientName?: string
  serviceDate?: string
  status: LegacyStatus
  pageOrder: string[]
  createdAt: number
  updatedAt: number
}

export interface LegacyPage {
  id: string
  claimId: string
  kind: 'image' | 'pdf'
  category: PageCategory
  name: string
  original: Blob
  processed?: Blob
  thumb?: Blob
  edit?: PageEdit
  pdfPageCount?: number
  createdAt: number
}

export interface CachedBlob {
  path: string
  blob: Blob
  cachedAt: number
}

export const db = new Dexie('hica') as Dexie & {
  claims: EntityTable<LegacyClaim, 'id'>
  pages: EntityTable<LegacyPage, 'id'>
  blobs: EntityTable<CachedBlob, 'path'>
}

db.version(1).stores({
  claims: 'id, updatedAt, status',
  pages: 'id, claimId',
})
db.version(2).stores({
  claims: 'id, updatedAt, status',
  pages: 'id, claimId',
  blobs: 'path, cachedAt',
})

/** Drops cached files (on sign-out: health data should not linger on the device). */
export async function clearBlobCache() {
  await db.blobs.clear()
}
