/**
 * Gets invoice data out of files, entirely on the device:
 *  - Hacienda XML → exact data.
 *  - PDF with a text layer (electronic invoices sent by email) → pdf.js text.
 *  - Photos and scanned PDFs → OCR with tesseract.js (Spanish).
 * The heavy libraries load only when someone actually reads an invoice.
 */
import type { ClaimPage } from '../data/types'
import { getBlob } from '../data/api'
import { parseHaciendaXml, parseInvoiceText, type InvoiceData } from './invoice'
import { pdfSourcePath } from './pages'

type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>

export type Progress = (msg: string) => void

async function pdfjs() {
  const [lib, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  return lib
}

/** Text of the first pages of a PDF, one line per visual line. Empty when the PDF is a scan. */
async function pdfText(blob: Blob, maxPages = 4): Promise<{ text: string; doc: import('pdfjs-dist').PDFDocumentProxy; close: () => Promise<void> }> {
  const lib = await pdfjs()
  const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
  const doc = await task.promise
  const out: string[] = []
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    // Group pieces by baseline so table columns on the same row stay on one line.
    const rows = new Map<number, { x: number; s: string }[]>()
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue
      const y = Math.round(it.transform[5] / 3)
      const row = rows.get(y) ?? []
      row.push({ x: it.transform[4], s: it.str })
      rows.set(y, row)
    }
    ;[...rows.entries()].sort((a, b) => b[0] - a[0])
      .forEach(([, row]) => out.push(row.sort((a, b) => a.x - b.x).map((r) => r.s).join(' ')))
  }
  return { text: out.join('\n'), doc, close: () => task.destroy() }
}

async function renderPdfPage(doc: import('pdfjs-dist').PDFDocumentProxy, n = 1): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(n)
  const viewport = page.getViewport({ scale: 2.2 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport }).promise
  return canvas
}

/** One OCR engine per reading session; call close() when done. */
export class InvoiceReader {
  private ocr?: Promise<TesseractWorker>
  private onProgress: Progress

  constructor(onProgress: Progress = () => {}) {
    this.onProgress = onProgress
  }

  private worker(): Promise<TesseractWorker> {
    this.ocr ??= (async () => {
      this.onProgress('Preparando el lector de fotos (la primera vez descarga unos MB)…')
      const { createWorker } = await import('tesseract.js')
      // Engine and Spanish model come from our own site (see ocrAssets in vite.config.ts).
      const base = `${import.meta.env.BASE_URL}ocr`
      return createWorker('spa', 1 /* LSTM only */, {
        workerPath: `${base}/worker.min.js`,
        corePath: base,
        langPath: base,
        workerBlobURL: false,
      })
    })()
    return this.ocr
  }

  private async recognize(image: Blob | HTMLCanvasElement): Promise<string> {
    const w = await this.worker()
    const { data } = await w.recognize(image)
    return data.text
  }

  async readXml(file: Blob): Promise<InvoiceData | null> {
    return parseHaciendaXml(await file.text())
  }

  async readPdf(blob: Blob): Promise<InvoiceData> {
    const { text, doc, close } = await pdfText(blob)
    try {
      // Fewer than ~40 letters means there is no real text layer: it's a scan.
      if ((text.match(/[a-z]/gi)?.length ?? 0) >= 40) return parseInvoiceText(text, 'pdf')
      this.onProgress('El PDF es una imagen; leyendo con OCR…')
      return parseInvoiceText(await this.recognize(await renderPdfPage(doc)), 'ocr')
    } finally {
      void close()
    }
  }

  async readImage(blob: Blob): Promise<InvoiceData> {
    return parseInvoiceText(await this.recognize(blob), 'ocr')
  }

  /** Reads a claim page (uses the adjusted black-and-white image for photos). */
  async readPage(page: ClaimPage): Promise<InvoiceData> {
    const blob = await getBlob(pdfSourcePath(page))
    return page.kind === 'pdf' ? this.readPdf(blob) : this.readImage(blob)
  }

  async close(): Promise<void> {
    const w = await this.ocr?.catch(() => undefined)
    this.ocr = undefined
    await w?.terminate().catch(() => {})
  }
}

export const isXmlFile = (f: File) => f.type.includes('xml') || f.name.toLowerCase().endsWith('.xml')
