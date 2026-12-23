import {
  currentUserId, deletePageRow, insertPage, nextPagePosition, removeBlobs, updatePage, uploadBlob, getBlob,
} from '../data/api'
import type { ClaimPage, PageCategory, PageEdit, PageSource } from '../data/types'
import { detectDocument } from './detect'
import type { Quad } from './geometry'
import {
  DEFAULT_EDIT, FULL_QUAD, blobToCanvas, canvasToBlob, canvasToRaster, makeThumb, renderPage, scaleCanvas,
} from './image'
import { countPdfPages } from './pdf'

/** Runs document detection on a small copy; returns a normalised quad. */
export function autoQuad(source: HTMLCanvasElement): Quad | null {
  const small = scaleCanvas(source, 400)
  const q = detectDocument(canvasToRaster(small))
  if (!q) return null
  // Pull corners ~1% towards the centre so no background sneaks in at the edges.
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4
  return q.map((p) => ({
    x: (p.x + (cx - p.x) * 0.012) / (small.width - 1),
    y: (p.y + (cy - p.y) * 0.012) / (small.height - 1),
  })) as Quad
}

/** Short random suffix so every new version of a file gets a new path (keeps caches valid forever). */
const rev = () => Math.random().toString(36).slice(2, 8)

const folder = (uid: string, claimId: string, pageId: string) => `${uid}/${claimId}/${pageId}`

export interface NewImage {
  blob: Blob
  name: string
  source: PageSource
  detect: boolean
  category?: PageCategory
  /** Pre-computed crop (prototype import). */
  edit?: PageEdit
}

/** Processes a photo/image on the device, uploads original + adjusted version + thumbnail, and adds the page. */
export async function addImagePage(claimId: string, img: NewImage): Promise<ClaimPage> {
  const uid = await currentUserId()
  const canvas = await blobToCanvas(img.blob)
  const original = await canvasToBlob(canvas, 'image/jpeg', 0.9)
  const quad = img.edit?.quad ?? ((img.detect && autoQuad(canvas)) || FULL_QUAD)
  const edit: PageEdit = { ...DEFAULT_EDIT, ...img.edit, quad }
  const processedCanvas = await renderPage(original, edit)
  const processed = await canvasToBlob(processedCanvas)
  const thumb = await makeThumb(processedCanvas)

  const id = crypto.randomUUID()
  const dir = folder(uid, claimId, id)
  const paths = {
    original_path: `${dir}/original.jpg`,
    processed_path: `${dir}/ajustada-${rev()}.jpg`,
    thumb_path: `${dir}/miniatura-${rev()}.jpg`,
  }
  await uploadBlob(paths.original_path, original)
  await uploadBlob(paths.processed_path, processed)
  await uploadBlob(paths.thumb_path, thumb)
  try {
    return await insertPage({
      id, claim_id: claimId, item_id: null, kind: 'image', category: img.category ?? 'otro', source: img.source,
      name: img.name, position: await nextPagePosition(claimId), ...paths, edit, pdf_page_count: null,
    })
  } catch (e) {
    await removeBlobs(Object.values(paths)).catch(() => {})
    throw e
  }
}

export async function addPdfPage(claimId: string, file: Blob, name: string, category: PageCategory = 'otro'): Promise<ClaimPage> {
  let count: number
  try {
    count = await countPdfPages(file)
  } catch {
    throw new Error(`"${name}" no es un PDF válido o está protegido.`)
  }
  const uid = await currentUserId()
  const id = crypto.randomUUID()
  const path = `${folder(uid, claimId, id)}/documento.pdf`
  await uploadBlob(path, file.type === 'application/pdf' ? file : new Blob([file], { type: 'application/pdf' }))
  try {
    return await insertPage({
      id, claim_id: claimId, item_id: null, kind: 'pdf', category, source: 'archivo', name,
      position: await nextPagePosition(claimId), original_path: path, processed_path: null, thumb_path: null,
      edit: null, pdf_page_count: count,
    })
  } catch (e) {
    await removeBlobs([path]).catch(() => {})
    throw e
  }
}

export const isPdfFile = (f: File) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')

/** Re-renders a page with new adjustments and swaps its files. */
export async function saveEdit(page: ClaimPage, edit: PageEdit): Promise<ClaimPage> {
  const original = await getBlob(page.original_path)
  const canvas = await renderPage(original, edit)
  const dir = page.original_path.slice(0, page.original_path.lastIndexOf('/'))
  const processed_path = `${dir}/ajustada-${rev()}.jpg`
  const thumb_path = `${dir}/miniatura-${rev()}.jpg`
  await uploadBlob(processed_path, await canvasToBlob(canvas))
  await uploadBlob(thumb_path, await makeThumb(canvas))
  const updated = await updatePage(page.id, { edit, processed_path, thumb_path })
  await removeBlobs([page.processed_path, page.thumb_path]).catch(() => {})
  return updated
}

export async function removePage(page: ClaimPage): Promise<void> {
  await deletePageRow(page.id)
  await removeBlobs([page.original_path, page.processed_path, page.thumb_path]).catch(() => {})
}

/** Moves a page one slot earlier/later by swapping positions with its neighbour. */
export async function movePage(pages: ClaimPage[], pageId: string, delta: -1 | 1): Promise<void> {
  const i = pages.findIndex((p) => p.id === pageId)
  const j = i + delta
  if (i < 0 || j < 0 || j >= pages.length) return
  // Normalise positions first so ties (same position) can't make a swap a no-op.
  const order = pages.map((p) => p.id)
  ;[order[i], order[j]] = [order[j], order[i]]
  await Promise.all(order.map((id, pos) => {
    const p = pages.find((x) => x.id === id)!
    return p.position === pos ? null : updatePage(id, { position: pos })
  }))
}

/** File that goes into the PDF for a page. */
export function pdfSourcePath(page: Pick<ClaimPage, 'kind' | 'processed_path' | 'original_path'>): string {
  return page.kind === 'image' ? page.processed_path ?? page.original_path : page.original_path
}
