import { createClaim, listCatalog, saveCatalog, updateClaim } from '../data/api'
import { db } from '../db'
import { fold } from './format'
import { addImagePage, addPdfPage } from './pages'

/** Claims created with the first (offline-only) prototype that are still only on this device. */
export const countLegacyClaims = () => db.claims.count()

/**
 * Uploads every prototype claim to Supabase: patient (found or created by name), date, title,
 * status and pages (re-using the crop/filters chosen back then). Each claim is removed locally
 * once it is fully uploaded, so the import can be resumed if it stops half way.
 */
export async function importLegacyClaims(onProgress: (done: number, total: number) => void): Promise<void> {
  const claims = await db.claims.orderBy('updatedAt').toArray()
  const patients = await listCatalog('patients')
  let done = 0
  onProgress(done, claims.length)
  for (const old of claims) {
    let patientId: string | null = null
    if (old.patientName?.trim()) {
      const found = patients.find((p) => fold(p.name) === fold(old.patientName))
      if (found) patientId = found.id
      else {
        const created = await saveCatalog('patients', { name: old.patientName.trim() })
        patients.push(created)
        patientId = created.id
      }
    }
    const claim = await createClaim({ title: old.title, patient_id: patientId, service_date: old.serviceDate ?? null })
    const pages = await db.pages.where('claimId').equals(old.id).toArray()
    const byId = new Map(pages.map((p) => [p.id, p]))
    for (const pid of old.pageOrder) {
      const p = byId.get(pid)
      if (!p) continue
      if (p.kind === 'pdf') await addPdfPage(claim.id, p.original, p.name, p.category)
      else await addImagePage(claim.id, { blob: p.original, name: p.name, source: 'archivo', detect: false, category: p.category, edit: p.edit })
    }
    if (old.status !== 'borrador') await updateClaim(claim.id, { status: old.status })
    await db.transaction('rw', db.claims, db.pages, async () => {
      await db.pages.where('claimId').equals(old.id).delete()
      await db.claims.delete(old.id)
    })
    onProgress(++done, claims.length)
  }
}
