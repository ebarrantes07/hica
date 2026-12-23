import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useBlob } from '../data/queries'
import { openPdf } from '../lib/pdfjs'
import { ViewerShell } from './ViewerShell'

/** Keeps a page canvas within what phones can allocate. */
const MAX_PIXELS = 12_000_000

function PdfPage({ doc, n, width }: { doc: PDFDocumentProxy; n: number; width: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  // Height ÷ width; A4 until the page is known.
  const [ratio, setRatio] = useState(1.414)
  const [failed, setFailed] = useState(false)

  // Only pages close to the screen are drawn, and they are dropped when far away.
  useEffect(() => {
    const el = holder.current!
    // The margin only works against the element that scrolls.
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: el.closest('.viewer'), rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    const el = holder.current!
    if (!near) { el.replaceChildren(); return }
    let cancelled = false
    let stop = () => {}
    const draw = async () => {
      const page = await doc.getPage(n)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const wanted = (width * Math.max(window.devicePixelRatio || 1, 2)) / base.width
      const scale = Math.min(wanted, Math.sqrt(MAX_PIXELS / (base.width * base.height)))
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const task = page.render({ canvas, viewport })
      stop = () => task.cancel()
      await task.promise
      if (cancelled) return
      setRatio(base.height / base.width)
      setFailed(false)
      el.replaceChildren(canvas)
    }
    draw().catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; stop() }
  }, [doc, n, width, near])

  return (
    <div className="pdf-sheet" style={{ width, height: width * ratio }} role="img" aria-label={`Página ${n}`}>
      <div ref={holder} />
      {failed && <p>No se pudo mostrar la página {n}. Descarga el PDF para verla.</p>}
    </div>
  )
}

function readableError(e: unknown): string {
  if (e instanceof Error && e.name === 'PasswordException') return 'Este PDF tiene contraseña. Descárgalo para abrirlo con otra aplicación.'
  if (e instanceof Error && e.name === 'InvalidPDFException') return 'El archivo está dañado o no es un PDF.'
  return e instanceof Error ? e.message : String(e)
}

/** Viewer for a PDF kept in Storage. Works inside the installed app, where new tabs are unreliable. */
export function PdfViewer({ path, name, footer, onClose }: { path: string; name: string; footer?: ReactNode; onClose: () => void }) {
  const { data: blob, error } = useBlob(path)
  return <PdfBlobViewer blob={blob} error={error?.message} name={name} footer={footer} onClose={onClose} />
}

export function PdfBlobViewer({ blob, name, error: loadError, footer, onClose }: {
  blob?: Blob; name: string; error?: string; footer?: ReactNode; onClose: () => void
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!blob) return
    let cancelled = false
    let close = () => {}
    openPdf(blob).then(async (task) => {
      close = () => { void task.destroy() }
      if (cancelled) return close()
      const d = await task.promise
      if (!cancelled) setDoc(d)
    }).catch((e) => { if (!cancelled) setError(readableError(e)) })
    return () => { cancelled = true; close() }
  }, [blob])

  return (
    <ViewerShell name={name} blob={blob} fileName={/\.pdf$/i.test(name) ? name : `${name}.pdf`}
      error={error ?? loadError} ready={!!doc} footer={footer} onClose={onClose}>
      {(width) => doc && Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} n={i + 1} width={width} />)}
    </ViewerShell>
  )
}
