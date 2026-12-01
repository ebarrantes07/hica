import { db, newId, touchClaim, type Page, type PageCategory, type PageEdit } from '../db'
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

async function appendToClaim(claimId: string, pageId: string) {
  const claim = await db.claims.get(claimId)
  if (!claim) throw new Error('Reclamo no encontrado')
  await touchClaim(claimId, { pageOrder: [...claim.pageOrder, pageId] })
}

export async function addImagePage(
  claimId: string, blob: Blob, name: string, opts: { detect: boolean; category?: PageCategory },
): Promise<Page> {
  const canvas = await blobToCanvas(blob)
  const original = await canvasToBlob(canvas, 'image/jpeg', 0.9)
  const quad = (opts.detect && autoQuad(canvas)) || FULL_QUAD
  const edit: PageEdit = { ...DEFAULT_EDIT, quad }
  const processedCanvas = await renderPage(original, edit)
  const page: Page = {
    id: newId(),
    claimId,
    kind: 'image',
    category: opts.category ?? 'otro',
    name,
    original,
    processed: await canvasToBlob(processedCanvas),
    thumb: await makeThumb(processedCanvas),
    edit,
    createdAt: Date.now(),
  }
  await db.pages.add(page)
  await appendToClaim(claimId, page.id)
  return page
}

export async function addPdfPage(claimId: string, file: File, category: PageCategory = 'otro'): Promise<Page> {
  let count: number
  try {
    count = await countPdfPages(file)
  } catch {
    throw new Error(`"${file.name}" no es un PDF válido o está protegido.`)
  }
  const page: Page = {
    id: newId(),
    claimId,
    kind: 'pdf',
    category,
    name: file.name,
    original: file,
    pdfPageCount: count,
    createdAt: Date.now(),
  }
  await db.pages.add(page)
  await appendToClaim(claimId, page.id)
  return page
}

export async function addFiles(claimId: string, files: Iterable<File>): Promise<string[]> {
  const errors: string[] = []
  for (const f of files) {
    try {
      if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) await addPdfPage(claimId, f)
      else await addImagePage(claimId, f, f.name, { detect: false })
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e))
    }
  }
  return errors
}

export async function saveEdit(page: Page, edit: PageEdit) {
  const canvas = await renderPage(page.original, edit)
  await db.pages.update(page.id, {
    edit,
    processed: await canvasToBlob(canvas),
    thumb: await makeThumb(canvas),
  })
}

export async function removePage(page: Page) {
  const claim = await db.claims.get(page.claimId)
  await db.pages.delete(page.id)
  if (claim) await touchClaim(claim.id, { pageOrder: claim.pageOrder.filter((id) => id !== page.id) })
}

export async function movePage(claimId: string, pageId: string, delta: number) {
  const claim = await db.claims.get(claimId)
  if (!claim) return
  const order = [...claim.pageOrder]
  const i = order.indexOf(pageId)
  const j = i + delta
  if (i < 0 || j < 0 || j >= order.length) return
  ;[order[i], order[j]] = [order[j], order[i]]
  await touchClaim(claimId, { pageOrder: order })
}
