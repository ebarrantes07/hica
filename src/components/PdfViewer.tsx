import { useQuery } from '@tanstack/react-query'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import { getBlob } from '../data/api'
import { keys } from '../data/queries'
import { useObjectUrl } from '../hooks'
import { openPdf } from '../lib/pdfjs'

const ZOOMS = [1, 1.5, 2, 3]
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

/** Full-screen viewer for a PDF kept in Storage. Works inside the installed app, where new tabs are unreliable. */
export function PdfViewer({ path, name, onClose }: { path: string; name: string; onClose: () => void }) {
  const { data: blob, error: loadError } = useQuery({ queryKey: keys.blob(path), queryFn: () => getBlob(path), staleTime: Infinity })
  const url = useObjectUrl(blob)
  const scroller = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [error, setError] = useState<string>()
  const [fit, setFit] = useState(0)
  const [zoom, setZoom] = useState(0)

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

  useEffect(() => {
    const el = scroller.current!
    const measure = () => setFit(Math.min(el.clientWidth - 16, 900))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    closeBtn.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const problem = error ?? loadError?.message
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={name}>
      <header className="topbar dark">
        <button ref={closeBtn} className="icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
        <h1 className="viewer-name">{name}</h1>
        <button className="icon-btn" onClick={() => setZoom((z) => z - 1)} disabled={zoom === 0} aria-label="Alejar">−</button>
        <button className="icon-btn" onClick={() => setZoom((z) => z + 1)} disabled={zoom === ZOOMS.length - 1} aria-label="Acercar">+</button>
        {url && <a className="btn ghost" href={url} download={/\.pdf$/i.test(name) ? name : `${name}.pdf`}>Descargar</a>}
      </header>
      <div className="viewer" ref={scroller}>
        {problem ? <p className="viewer-note" role="alert">{problem}</p>
          : !doc ? <div className="spinner viewer-note" role="status" aria-label="Abriendo el PDF" />
            : fit > 0 && Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} n={i + 1} width={fit * ZOOMS[zoom]} />)}
      </div>
    </div>
  )
}
