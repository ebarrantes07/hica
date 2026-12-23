import { currentUserId, listFiles, removeBlobs, uploadBlob } from '../data/api'
import type { ClaimPage } from '../data/types'
import { pdfSourcePath } from './pages'

export type PdfOrder = 'type' | 'manual'

/** The last PDF generated for a claim. Its file name keeps when it was made and from which documents. */
export interface SavedPdf {
  path: string
  name: string
  /** Epoch ms. */
  createdAt: number
  /** signatureHash() of the documents it was made from. */
  hash: string
  /** Whether the documents were sorted by type or left in the order of the claim. */
  order: PdfOrder
}

/** Changes when a document is added, removed, adjusted or moved. */
export const pdfSignature = (pages: Pick<ClaimPage, 'id' | 'kind' | 'processed_path' | 'original_path'>[]) =>
  pages.map((p) => `${p.id}:${pdfSourcePath(p)}`).join('|')

/** Short non-cryptographic hash (cyrb53), only to tell whether the documents changed. */
export function signatureHash(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0')
}

export const savedPdfFile = (s: Omit<SavedPdf, 'path'>) => `${s.createdAt}-${s.order === 'type' ? 't' : 'm'}${s.hash}-${s.name}`

export function parseSavedPdf(path: string): SavedPdf | null {
  const m = /^(\d+)-([tm])([0-9a-f]{14})-(.+)$/.exec(path.slice(path.lastIndexOf('/') + 1))
  return m && { path, createdAt: Number(m[1]), order: m[2] === 't' ? 'type' : 'manual', hash: m[3], name: m[4] }
}

const folder = async (claimId: string) => `${await currentUserId()}/${claimId}/generado`

async function listSaved(claimId: string): Promise<SavedPdf[]> {
  return (await listFiles(await folder(claimId))).map(parseSavedPdf)
    .filter((s): s is SavedPdf => !!s).sort((a, b) => b.createdAt - a.createdAt)
}

export const getSavedPdf = async (claimId: string): Promise<SavedPdf | null> => (await listSaved(claimId))[0] ?? null

/** Keeps the PDF with the claim, in place of the previous one. */
export async function savePdf(claimId: string, blob: Blob, name: string, signature: string, order: PdfOrder): Promise<SavedPdf> {
  const info = { createdAt: Date.now(), hash: signatureHash(signature), order, name }
  const saved = { ...info, path: `${await folder(claimId)}/${savedPdfFile(info)}` }
  await uploadBlob(saved.path, blob)
  // The new copy is safe; leftovers only take space.
  await listSaved(claimId)
    .then((all) => removeBlobs(all.filter((s) => s.createdAt < saved.createdAt).map((s) => s.path)))
    .catch(() => {})
  return saved
}
