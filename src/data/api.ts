import { db } from '../db'
import { BUCKET, supabase } from '../lib/supabase'
import type {
  Claim, ClaimExport, ClaimItem, ClaimOverview, ClaimPage, Doctor, Insurer, Patient, Provider, StatusChange,
} from './types'

/** Throws a readable error for a Supabase response. */
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(translateError(res.error.message))
  return res.data
}

function translateError(msg: string): string {
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.'
  if (/JWT expired|invalid JWT/i.test(msg)) return 'Tu sesión venció. Vuelve a iniciar sesión.'
  if (/row-level security|42501/i.test(msg)) return 'No tienes permiso para esa acción.'
  return msg
}

export async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw new Error('Tu sesión venció. Vuelve a iniciar sesión.')
  return id
}

// ---------------------------------------------------------------------------
// Storage (with the local blob cache)
// ---------------------------------------------------------------------------

export async function uploadBlob(path: string, blob: Blob): Promise<void> {
  const res = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: blob.type || 'application/octet-stream',
    upsert: false,
    cacheControl: '31536000',
  })
  if (res.error) throw new Error(`No se pudo subir el archivo: ${translateError(res.error.message)}`)
  await db.blobs.put({ path, blob, cachedAt: Date.now() }).catch(() => {})
}

export async function getBlob(path: string): Promise<Blob> {
  const cached = await db.blobs.get(path).catch(() => undefined)
  if (cached) return cached.blob
  const res = await supabase.storage.from(BUCKET).download(path)
  if (res.error || !res.data) throw new Error(`No se pudo descargar el archivo: ${translateError(res.error?.message ?? '')}`)
  await db.blobs.put({ path, blob: res.data, cachedAt: Date.now() }).catch(() => {})
  return res.data
}

export async function removeBlobs(paths: (string | null | undefined)[]): Promise<void> {
  const list = paths.filter((p): p is string => !!p)
  if (!list.length) return
  await supabase.storage.from(BUCKET).remove(list)
  await db.blobs.bulkDelete(list).catch(() => {})
}

/** Paths of the files directly inside a folder. */
export async function listFiles(prefix: string): Promise<string[]> {
  const res = await supabase.storage.from(BUCKET).list(prefix, { limit: 100, sortBy: { column: 'name', order: 'desc' } })
  if (res.error) throw new Error(translateError(res.error.message))
  return res.data.filter((f) => f.id).map((f) => `${prefix}/${f.name}`)
}

/** Lists every file under a folder (one level deep is enough for our layout: <uid>/<claim>/<page>/file). */
async function listFolder(prefix: string): Promise<string[]> {
  const out: string[] = []
  const res = await supabase.storage.from(BUCKET).list(prefix, { limit: 1000 })
  for (const entry of res.data ?? []) {
    const full = `${prefix}/${entry.name}`
    // Folders come back without an id.
    if (entry.id) out.push(full)
    else out.push(...await listFolder(full))
  }
  return out
}

// ---------------------------------------------------------------------------
// Catalogs
// ---------------------------------------------------------------------------

export type CatalogName = 'patients' | 'doctors' | 'providers' | 'insurers'
export type CatalogRow = { patients: Patient; doctors: Doctor; providers: Provider; insurers: Insurer }
type Editable<T> = Partial<Omit<T, 'id' | 'owner_id' | 'created_at'>>

export async function listCatalog<K extends CatalogName>(table: K): Promise<CatalogRow[K][]> {
  return check(await supabase.from(table).select('*').order('name')) as CatalogRow[K][]
}

export async function saveCatalog<K extends CatalogName>(
  table: K, row: Editable<CatalogRow[K]> & { id?: string },
): Promise<CatalogRow[K]> {
  const { id, ...fields } = row
  const q = id
    ? supabase.from(table).update(fields).eq('id', id).select().single()
    : supabase.from(table).insert(fields).select().single()
  return check(await q) as CatalogRow[K]
}

export async function deleteCatalog(table: CatalogName, id: string): Promise<void> {
  check(await supabase.from(table).delete().eq('id', id))
}

// ---------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------

export async function listClaims(): Promise<ClaimOverview[]> {
  return check(
    await supabase.from('claims_overview').select('*')
      .order('service_date', { ascending: false, nullsFirst: true })
      .order('created_at', { ascending: false }),
  ) as ClaimOverview[]
}

export async function getClaim(id: string): Promise<Claim | null> {
  return check(await supabase.from('claims').select('*').eq('id', id).maybeSingle()) as Claim | null
}

export async function createClaim(fields: Partial<Claim> = {}): Promise<Claim> {
  return check(await supabase.from('claims').insert(fields).select().single()) as Claim
}

export type ClaimPatch = Partial<Omit<Claim, 'id' | 'owner_id' | 'created_at' | 'updated_at' | 'total_amount'>>

export async function updateClaim(id: string, patch: ClaimPatch): Promise<Claim> {
  return check(await supabase.from('claims').update(patch).eq('id', id).select().single()) as Claim
}

export async function deleteClaim(id: string): Promise<void> {
  const uid = await currentUserId()
  const files = await listFolder(`${uid}/${id}`).catch(() => [])
  check(await supabase.from('claims').delete().eq('id', id))
  // Rows are gone (cascade); now the files. Failures here only leave orphans in a private bucket.
  for (let i = 0; i < files.length; i += 100) await removeBlobs(files.slice(i, i + 100)).catch(() => {})
}

export async function listStatusHistory(claimId: string): Promise<StatusChange[]> {
  return check(
    await supabase.from('claim_status_history').select('id, claim_id, old_status, new_status, changed_at, note')
      .eq('claim_id', claimId).order('changed_at'),
  ) as StatusChange[]
}

// ---------------------------------------------------------------------------
// Line items
// ---------------------------------------------------------------------------

export async function listItems(claimId: string): Promise<ClaimItem[]> {
  return check(
    await supabase.from('claim_items').select('*').eq('claim_id', claimId).order('position').order('created_at'),
  ) as ClaimItem[]
}

/** Kind and amount of every line, for the metrics. Read in pages: the API returns at most 1000 rows per request. */
export async function listAllItems(): Promise<Pick<ClaimItem, 'claim_id' | 'kind' | 'amount'>[]> {
  const size = 1000
  const out: Pick<ClaimItem, 'claim_id' | 'kind' | 'amount'>[] = []
  for (;;) {
    const rows = check(
      await supabase.from('claim_items').select('claim_id, kind, amount').order('id').range(out.length, out.length + size - 1),
    ) as Pick<ClaimItem, 'claim_id' | 'kind' | 'amount'>[]
    out.push(...rows)
    if (rows.length < size) return out
  }
}

export type ItemPatch = Partial<Omit<ClaimItem, 'id' | 'owner_id' | 'created_at' | 'claim_id'>>

export async function addItem(claimId: string, fields: ItemPatch): Promise<ClaimItem> {
  return check(await supabase.from('claim_items').insert({ ...fields, claim_id: claimId }).select().single()) as ClaimItem
}

export async function updateItem(id: string, patch: ItemPatch): Promise<ClaimItem> {
  return check(await supabase.from('claim_items').update(patch).eq('id', id).select().single()) as ClaimItem
}

export async function deleteItem(id: string): Promise<void> {
  check(await supabase.from('claim_items').delete().eq('id', id))
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

export async function listPages(claimId: string): Promise<ClaimPage[]> {
  return check(
    await supabase.from('claim_pages').select('*').eq('claim_id', claimId).order('position').order('created_at'),
  ) as ClaimPage[]
}

export async function nextPagePosition(claimId: string): Promise<number> {
  const rows = check(
    await supabase.from('claim_pages').select('position').eq('claim_id', claimId)
      .order('position', { ascending: false }).limit(1),
  ) as { position: number }[]
  return rows.length ? rows[0].position + 1 : 0
}

export async function insertPage(row: Omit<ClaimPage, 'owner_id' | 'created_at'>): Promise<ClaimPage> {
  return check(await supabase.from('claim_pages').insert(row).select().single()) as ClaimPage
}

export type PagePatch = Partial<Pick<ClaimPage, 'category' | 'position' | 'processed_path' | 'thumb_path' | 'edit' | 'item_id' | 'name'>>

export async function updatePage(id: string, patch: PagePatch): Promise<ClaimPage> {
  return check(await supabase.from('claim_pages').update(patch).eq('id', id).select().single()) as ClaimPage
}

export async function deletePageRow(id: string): Promise<void> {
  check(await supabase.from('claim_pages').delete().eq('id', id))
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

export async function listExports(claimId: string): Promise<ClaimExport[]> {
  return check(
    await supabase.from('claim_exports').select('*').eq('claim_id', claimId).order('created_at', { ascending: false }),
  ) as ClaimExport[]
}

export async function insertExport(row: Omit<ClaimExport, 'id' | 'owner_id' | 'created_at'>): Promise<ClaimExport> {
  return check(await supabase.from('claim_exports').insert(row).select().single()) as ClaimExport
}
