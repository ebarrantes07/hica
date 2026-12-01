import Dexie, { type EntityTable } from 'dexie'
import type { Adjustments } from './lib/filters'
import type { Quad } from './lib/geometry'

export type ClaimStatus = 'borrador' | 'presentado' | 'en_tramite' | 'pagado' | 'rechazado'

export interface Claim {
  id: string
  title: string
  patientName?: string
  /** ISO date (YYYY-MM-DD) of the medical visit. */
  serviceDate?: string
  /** Reserved for the metadata module. */
  status: ClaimStatus
  /** Page ids in document order. */
  pageOrder: string[]
  createdAt: number
  updatedAt: number
}

export type PageCategory = 'formulario' | 'factura' | 'resultado' | 'receta' | 'otro'

export const CATEGORY_LABELS: Record<PageCategory, string> = {
  formulario: 'Formulario de reclamo',
  factura: 'Factura',
  resultado: 'Resultado de examen',
  receta: 'Receta',
  otro: 'Otro',
}

export interface PageEdit extends Adjustments {
  /** Crop corners normalised to 0..1 of the original image (TL, TR, BR, BL). */
  quad: Quad
  /** Clockwise rotation applied after cropping. */
  rotation: 0 | 90 | 180 | 270
}

export interface Page {
  id: string
  claimId: string
  kind: 'image' | 'pdf'
  category: PageCategory
  name: string
  /** Image: normalised JPEG of the original capture. PDF: the file as imported. */
  original: Blob
  /** Image only: result after crop/perspective/filters (JPEG). */
  processed?: Blob
  thumb?: Blob
  edit?: PageEdit
  /** PDF only. */
  pdfPageCount?: number
  createdAt: number
}

export const db = new Dexie('hica') as Dexie & {
  claims: EntityTable<Claim, 'id'>
  pages: EntityTable<Page, 'id'>
}

db.version(1).stores({
  claims: 'id, updatedAt, status',
  pages: 'id, claimId',
})

export const newId = () => crypto.randomUUID()

export async function touchClaim(id: string, patch: Partial<Claim> = {}) {
  await db.claims.update(id, { ...patch, updatedAt: Date.now() })
}

export async function deleteClaim(id: string) {
  await db.transaction('rw', db.claims, db.pages, async () => {
    await db.pages.where('claimId').equals(id).delete()
    await db.claims.delete(id)
  })
}
