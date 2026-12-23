import { useCallback, useState } from 'react'
import { updatePage } from '../data/api'
import { useStorageUrl } from '../data/queries'
import { CATEGORY_LABELS, type ClaimPage, type PageCategory } from '../data/types'
import { movePage, removePage } from '../lib/pages'
import { ImageViewer } from './ImageViewer'
import { PdfViewer } from './PdfViewer'

function PageCard({ page, index, pages, onEdit, onView, onChanged, onError }: {
  page: ClaimPage; index: number; pages: ClaimPage[]; onEdit: () => void; onView: () => void; onChanged: () => void; onError: (e: unknown) => void
}) {
  const thumb = useStorageUrl(page.thumb_path)
  const act = (fn: () => Promise<unknown>) => fn().then(onChanged, (e) => { onError(e); onChanged() })
  const total = pages.length
  return (
    <li className="card page-card">
      <button className="page-thumb" onClick={onView}
        aria-label={page.kind === 'image' ? `Ver página ${index + 1}` : `Abrir ${page.name}`}>
        {page.kind === 'image' && (thumb ? <img src={thumb} alt="" /> : <div className="spinner dark" />)}
        {page.kind === 'pdf' && (
          <div className="pdf-badge">
            <span>PDF</span>
            <small>{page.pdf_page_count} {page.pdf_page_count === 1 ? 'pág.' : 'págs.'}</small>
            <small className="pdf-name">{page.name}</small>
            <small className="pdf-open">Abrir</small>
          </div>
        )}
        <span className="page-num">{index + 1}</span>
      </button>
      <select
        value={page.category}
        onChange={(e) => act(() => updatePage(page.id, { category: e.target.value as PageCategory }))}
        aria-label="Tipo de documento"
      >
        {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <div className="page-actions">
        <button className="icon-btn" disabled={index === 0} onClick={() => act(() => movePage(pages, page.id, -1))} aria-label="Mover antes">◀</button>
        {page.kind === 'image' && <button className="icon-btn" onClick={onEdit} aria-label="Recortar y ajustar">✎</button>}
        <button className="icon-btn danger" onClick={() => { if (confirm('¿Quitar esta página?')) act(() => removePage(page)) }} aria-label="Quitar">✕</button>
        <button className="icon-btn" disabled={index === total - 1} onClick={() => act(() => movePage(pages, page.id, 1))} aria-label="Mover después">▶</button>
      </div>
    </li>
  )
}

export function PagesGrid({ pages, pending, onEdit, onChanged }: {
  pages: ClaimPage[]; pending: number; onEdit: (p: ClaimPage) => void; onChanged: () => void
}) {
  const [error, setError] = useState<string>()
  const [viewing, setViewing] = useState<ClaimPage>()
  const closeViewer = useCallback(() => setViewing(undefined), [])
  const totalPdfPages = pages.reduce((n, p) => n + (p.kind === 'pdf' ? p.pdf_page_count ?? 0 : 1), 0)
  return (
    <>
      <h2 className="section-title">
        Documentos <span className="muted">· {totalPdfPages} {totalPdfPages === 1 ? 'página' : 'páginas'} en el PDF</span>
      </h2>
      {pages.length === 0 && pending === 0 && (
        <div className="empty">
          <p>Agrega el formulario de reclamo, facturas y resultados.</p>
          <p className="muted">Usa la cámara para escanear papeles o sube imágenes y PDF existentes.</p>
        </div>
      )}
      <ol className="page-grid">
        {pages.map((p, i) => (
          <PageCard key={p.id} page={p} index={i} pages={pages} onEdit={() => onEdit(p)} onView={() => setViewing(p)} onChanged={onChanged}
            onError={(e) => setError(e instanceof Error ? e.message : String(e))} />
        ))}
        {Array.from({ length: pending }, (_, i) => (
          <li key={`pending-${i}`} className="card page-card pending" aria-label="Subiendo página">
            <div className="page-thumb"><div className="spinner dark" /></div>
            <p className="muted center">{i === 0 ? 'Procesando y subiendo…' : 'En espera…'}</p>
          </li>
        ))}
      </ol>
      {error && <p className="alert" role="alert" onClick={() => setError(undefined)}>{error}</p>}
      {viewing?.kind === 'pdf' && <PdfViewer path={viewing.original_path} name={viewing.name} onClose={closeViewer} />}
      {viewing?.kind === 'image' && (
        <ImageViewer page={viewing} title={`Página ${pages.findIndex((p) => p.id === viewing.id) + 1}`} onClose={closeViewer}
          action={<button className="btn ghost" onClick={() => { closeViewer(); onEdit(viewing) }}>Ajustar</button>} />
      )}
    </>
  )
}
