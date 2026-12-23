import { useCallback, useState } from 'react'
import { updatePage } from '../data/api'
import { useStorageUrl } from '../data/queries'
import { CATEGORY_LABELS, type ClaimPage, type PageCategory } from '../data/types'
import { movePage, removePage } from '../lib/pages'
import { Dialog } from './Dialog'
import { ImageViewer } from './ImageViewer'
import { PdfViewer } from './PdfViewer'

function PageCard({ page, index, onView }: { page: ClaimPage; index: number; onView: () => void }) {
  const thumb = useStorageUrl(page.thumb_path)
  // First word only ("Formulario", "Resultado"): the cards are narrow.
  const type = CATEGORY_LABELS[page.category].split(' ')[0]
  return (
    <li>
      <button className="card page-card" onClick={onView}
        aria-label={page.kind === 'image' ? `Ver página ${index + 1}, ${type}` : `Abrir ${page.name}, ${type}`}>
        <span className="page-thumb">
          {page.kind === 'image' && (thumb ? <img src={thumb} alt="" /> : <span className="spinner dark" />)}
          {page.kind === 'pdf' && (
            <span className="pdf-badge">
              <span>PDF</span>
              <small>{page.pdf_page_count} {page.pdf_page_count === 1 ? 'pág.' : 'págs.'}</small>
              <small className="pdf-name">{page.name}</small>
            </span>
          )}
          <span className="page-num">{index + 1}</span>
        </span>
        <span className="page-type">{type}</span>
      </button>
    </li>
  )
}

/** What can be done with the document being viewed: type, order, crop and delete. */
function PageTools({ page, pages, onEdit, onChanged }: {
  page: ClaimPage; pages: ClaimPage[]; onEdit: () => void; onChanged: () => Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const index = pages.findIndex((p) => p.id === page.id)
  // One at a time: moving again needs the new order.
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(undefined)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    await onChanged()
    setBusy(false)
  }
  return (
    <footer className="viewer-tools">
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="viewer-tools-row">
        <select aria-label="Tipo de documento" value={page.category} disabled={busy}
          onChange={(e) => act(() => updatePage(page.id, { category: e.target.value as PageCategory }))}>
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <div className="viewer-order" role="group" aria-label="Orden">
          <button className="icon-btn" disabled={busy || index === 0} onClick={() => act(() => movePage(pages, page.id, -1))} aria-label="Mover antes">◀</button>
          <span aria-live="polite">{index + 1} de {pages.length}</span>
          <button className="icon-btn" disabled={busy || index === pages.length - 1} onClick={() => act(() => movePage(pages, page.id, 1))} aria-label="Mover después">▶</button>
        </div>
      </div>
      <div className="viewer-tools-row">
        {page.kind === 'image' && <button className="btn ghost" disabled={busy} onClick={onEdit}>Ajustar</button>}
        <button className="btn ghost delete" disabled={busy}
          onClick={() => { if (confirm('¿Eliminar este documento del reclamo?')) void act(() => removePage(page)) }}>Eliminar</button>
      </div>
    </footer>
  )
}

export function PagesGrid({ pages, pending, onEdit, onChanged, onCamera, onFiles }: {
  pages: ClaimPage[]; pending: number; onEdit: (p: ClaimPage) => void; onChanged: () => Promise<unknown>
  onCamera: () => void; onFiles: () => void
}) {
  // By id, so the viewer follows the document when its type or place changes, and closes when it is deleted.
  const [viewingId, setViewingId] = useState<string>()
  const [adding, setAdding] = useState(false)
  const closeViewer = useCallback(() => setViewingId(undefined), [])
  const viewing = pages.find((p) => p.id === viewingId)
  const tools = viewing && (
    <PageTools key={viewing.id} page={viewing} pages={pages} onChanged={onChanged} onEdit={() => { closeViewer(); onEdit(viewing) }} />
  )
  return (
    <>
      <h2 className="section-title">Documentos {pages.length > 0 && <span className="muted">· {pages.length}</span>}</h2>
      {pages.length === 0 && pending === 0 && (
        <div className="empty">
          <p>Agrega el formulario de reclamo, facturas y resultados.</p>
          <p className="muted">Usa la cámara para escanear papeles o sube imágenes y PDF existentes.</p>
        </div>
      )}
      <ol className="page-grid">
        {pages.map((p, i) => <PageCard key={p.id} page={p} index={i} onView={() => setViewingId(p.id)} />)}
        {Array.from({ length: pending }, (_, i) => (
          <li key={`pending-${i}`} className="card page-card pending" aria-label="Subiendo página">
            <span className="page-thumb"><span className="spinner dark" /></span>
            <span className="page-type">{i === 0 ? 'Subiendo…' : 'En espera…'}</span>
          </li>
        ))}
        {pages.length > 0 && (
          <li><button className="page-add" onClick={() => setAdding(true)}><span aria-hidden>+</span>Agregar</button></li>
        )}
      </ol>
      {adding && (
        <Dialog title="Agregar documentos" onClose={() => setAdding(false)}>
          <div className="row even">
            <button className="btn" onClick={() => { setAdding(false); onCamera() }}>Usar la cámara</button>
            <button className="btn" onClick={() => { setAdding(false); onFiles() }}>Elegir archivos</button>
          </div>
        </Dialog>
      )}
      {viewing?.kind === 'pdf' && <PdfViewer path={viewing.original_path} name={viewing.name} onClose={closeViewer} footer={tools} />}
      {viewing?.kind === 'image' && (
        <ImageViewer page={viewing} title={CATEGORY_LABELS[viewing.category]} onClose={closeViewer} footer={tools} />
      )}
    </>
  )
}
