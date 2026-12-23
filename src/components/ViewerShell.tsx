import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useObjectUrl } from '../hooks'
import { useBackClose } from '../lib/backClose'

const ZOOMS = [1, 1.5, 2, 3]

/** Full-screen frame shared by the photo and PDF viewers: name, zoom, download and scrolling area. */
export function ViewerShell({ name, blob, fileName, error, ready, action, footer, onClose, children }: {
  name: string
  blob?: Blob
  fileName: string
  error?: string
  ready: boolean
  action?: ReactNode
  /** Tools for what is being viewed, below it. */
  footer?: ReactNode
  onClose: () => void
  /** Draws the content at the given width in CSS pixels. */
  children: (width: number) => ReactNode
}) {
  useBackClose(onClose)
  const url = useObjectUrl(blob)
  const scroller = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const [fit, setFit] = useState(0)
  const [zoom, setZoom] = useState(0)

  useEffect(() => {
    const el = scroller.current!
    const measure = () => setFit(Math.min(el.clientWidth - 16, 900))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => { closeBtn.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={name}>
      <header className="topbar dark">
        <button ref={closeBtn} className="icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
        <h1 className="viewer-name">{name}</h1>
        <button className="icon-btn" onClick={() => setZoom((z) => z - 1)} disabled={zoom === 0} aria-label="Alejar">−</button>
        <button className="icon-btn" onClick={() => setZoom((z) => z + 1)} disabled={zoom === ZOOMS.length - 1} aria-label="Acercar">+</button>
        {url && (
          <a className="icon-btn viewer-download" href={url} download={fileName} aria-label="Descargar" title="Descargar">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4M7 10l5 5 5-5M12 15V3" />
            </svg>
          </a>
        )}
        {action}
      </header>
      <div className="viewer" ref={scroller}>
        {error ? <p className="viewer-note" role="alert">{error}</p>
          : !ready ? <div className="spinner viewer-note" role="status" aria-label="Abriendo" />
            : fit > 0 && children(fit * ZOOMS[zoom])}
      </div>
      {footer}
    </div>
  )
}
