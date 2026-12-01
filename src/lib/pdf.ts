// pdf-lib is loaded on demand to keep the first load small.
const lib = () => import('pdf-lib')
import { slug } from './format'

export interface PdfPart {
  kind: 'image' | 'pdf'
  name: string
  blob: Blob
}

// A4 in PDF points.
const A4 = { w: 595.28, h: 841.89 }
const MARGIN = 14

export async function countPdfPages(file: Blob): Promise<number> {
  const { PDFDocument } = await lib()
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true })
  return doc.getPageCount()
}

/** Builds one PDF out of the claim pages, in order. Images go on A4 pages fitted to the page. */
export async function buildClaimPdf(pages: PdfPart[], title: string): Promise<Uint8Array> {
  const { PDFDocument } = await lib()
  const out = await PDFDocument.create()
  out.setTitle(title)
  out.setProducer('HICA')
  out.setCreator('HICA – Health Insurance Control')
  out.setCreationDate(new Date())

  for (const page of pages) {
    if (page.kind === 'pdf') {
      let src: Awaited<ReturnType<typeof PDFDocument.load>>
      try {
        src = await PDFDocument.load(await page.blob.arrayBuffer(), { ignoreEncryption: true })
      } catch {
        throw new Error(`No se pudo leer el PDF "${page.name}"`)
      }
      const copied = await out.copyPages(src, src.getPageIndices())
      copied.forEach((p) => out.addPage(p))
      continue
    }
    const blob = page.blob
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const img = blob.type === 'image/png' ? await out.embedPng(bytes) : await out.embedJpg(bytes)
    const landscape = img.width > img.height
    const pw = landscape ? A4.h : A4.w
    const ph = landscape ? A4.w : A4.h
    const s = Math.min((pw - MARGIN * 2) / img.width, (ph - MARGIN * 2) / img.height)
    const w = img.width * s, h = img.height * s
    const p = out.addPage([pw, ph])
    p.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h })
  }
  return out.save()
}

/** "2026-03-05_Ana_Perez_Dr_Mora.pdf" — date of service, patient and doctor. */
export function pdfFileName(parts: { date?: string | null; patient?: string | null; doctor?: string | null; title?: string | null }): string {
  const bits = [parts.date || new Date().toISOString().slice(0, 10), parts.patient, parts.doctor]
    .filter(Boolean).map((b) => slug(String(b)))
  if (bits.length === 1 && parts.title) bits.push(slug(parts.title))
  return `${bits.filter(Boolean).join('_') || 'reclamo'}.pdf`
}
