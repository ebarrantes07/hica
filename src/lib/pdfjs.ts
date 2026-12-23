import type { PDFDocumentLoadingTask } from 'pdfjs-dist'

/** Loads pdf.js on demand and starts opening a PDF. Call destroy() on the task when done. */
export async function openPdf(blob: Blob): Promise<PDFDocumentLoadingTask> {
  const [lib, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  return lib.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    // Decoders for the image formats scanners use (see localAssets in vite.config.ts).
    wasmUrl: new URL(`${import.meta.env.BASE_URL}pdfjs/`, window.location.href).href,
  })
}
