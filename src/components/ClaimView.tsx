import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { CATEGORY_LABELS, db, touchClaim, type Page, type PageCategory } from '../db'
import { navigate, useObjectUrl } from '../hooks'
import { addFiles, addImagePage, movePage, removePage } from '../lib/pages'
import { buildClaimPdf, pdfFileName } from '../lib/pdf'
import { CameraCapture } from './CameraCapture'
import { PageEditor } from './PageEditor'

function PageCard({ page, index, total, onEdit }: { page: Page; index: number; total: number; onEdit: () => void }) {
  const thumb = useObjectUrl(page.thumb)
  return (
    <li className="card page-card">
      <button className="page-thumb" onClick={page.kind === 'image' ? onEdit : undefined} disabled={page.kind !== 'image'}
        aria-label={page.kind === 'image' ? `Editar página ${index + 1}` : page.name}>
        {page.kind === 'image' && thumb && <img src={thumb} alt="" />}
        {page.kind === 'pdf' && (
          <div className="pdf-badge">
            <span>PDF</span>
            <small>{page.pdfPageCount} {page.pdfPageCount === 1 ? 'pág.' : 'págs.'}</small>
          </div>
        )}
        <span className="page-num">{index + 1}</span>
      </button>
      <select
        value={page.category}
        onChange={(e) => db.pages.update(page.id, { category: e.target.value as PageCategory })}
        aria-label="Tipo de documento"
      >
        {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <div className="page-actions">
        <button className="icon-btn" disabled={index === 0} onClick={() => movePage(page.claimId, page.id, -1)} aria-label="Mover antes">◀</button>
        {page.kind === 'image' && <button className="icon-btn" onClick={onEdit} aria-label="Editar">✎</button>}
        <button className="icon-btn danger" onClick={() => { if (confirm('¿Quitar esta página?')) removePage(page) }} aria-label="Quitar">✕</button>
        <button className="icon-btn" disabled={index === total - 1} onClick={() => movePage(page.claimId, page.id, 1)} aria-label="Mover después">▶</button>
      </div>
    </li>
  )
}

export function ClaimView({ claimId }: { claimId: string }) {
  const claim = useLiveQuery(() => db.claims.get(claimId), [claimId])
  const pagesById = useLiveQuery(
    async () => new Map((await db.pages.where('claimId').equals(claimId).toArray()).map((p) => [p.id, p])),
    [claimId],
  )
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string>()
  const [errors, setErrors] = useState<string[]>([])
  const [editing, setEditing] = useState<string>()
  const [camera, setCamera] = useState(false)
  const [pdf, setPdf] = useState<{ blob: Blob; name: string }>()
  const pdfUrl = useObjectUrl(pdf?.blob)

  if (claim === undefined || pagesById === undefined) return <div className="screen"><p className="content">Cargando…</p></div>
  if (claim === null) return <div className="screen"><p className="content">Reclamo no encontrado. <a href="#/">Volver</a></p></div>

  const pages = claim.pageOrder.map((id) => pagesById.get(id)).filter((p): p is Page => !!p)
  const totalPdfPages = pages.reduce((n, p) => n + (p.kind === 'pdf' ? p.pdfPageCount ?? 0 : 1), 0)
  const editingPage = editing ? pagesById.get(editing) : undefined

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setErrors([])
    try { await fn() } catch (e) { setErrors([e instanceof Error ? e.message : String(e)]) } finally { setBusy(undefined) }
  }

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return
    const list = [...files]
    run('Importando…', async () => {
      const errs = await addFiles(claimId, list)
      setPdf(undefined)
      if (errs.length) setErrors(errs)
    })
  }

  const onCameraPhoto = async (blob: Blob) => {
    await addImagePage(claimId, blob, `Foto ${new Date().toLocaleTimeString('es-CR')}`, { detect: true })
    setPdf(undefined)
  }

  const openCamera = () => {
    if (typeof navigator.mediaDevices?.getUserMedia === 'function') setCamera(true)
    else cameraInput.current?.click()
  }

  const generate = () => run('Generando PDF…', async () => {
    const bytes = await buildClaimPdf(pages, claim.title)
    setPdf({ blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), name: pdfFileName(claim.title) })
  })

  const canShare = pdf && 'canShare' in navigator
    && navigator.canShare({ files: [new File([pdf.blob], pdf.name, { type: 'application/pdf' })] })

  const share = () => pdf && navigator.share({
    files: [new File([pdf.blob], pdf.name, { type: 'application/pdf' })],
    title: claim.title,
  }).catch(() => {})

  return (
    <div className="screen">
      <header className="topbar">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Volver">←</button>
        <input
          className="title-input"
          defaultValue={claim.title}
          aria-label="Nombre del reclamo"
          onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== claim.title) touchClaim(claimId, { title: t }) }}
        />
      </header>

      <main className="content">
        <section className="card meta">
          <label>
            Paciente
            <input defaultValue={claim.patientName ?? ''} placeholder="Nombre del paciente"
              onBlur={(e) => touchClaim(claimId, { patientName: e.target.value.trim() || undefined })} />
          </label>
          <label>
            Fecha de atención
            <input type="date" defaultValue={claim.serviceDate ?? ''}
              onChange={(e) => touchClaim(claimId, { serviceDate: e.target.value || undefined })} />
          </label>
        </section>

        <h2 className="section-title">
          Documentos <span className="muted">· {totalPdfPages} {totalPdfPages === 1 ? 'página' : 'páginas'} en el PDF</span>
        </h2>

        {pages.length === 0 && (
          <div className="empty">
            <p>Agrega el formulario de reclamo, facturas y resultados.</p>
            <p className="muted">Usa la cámara para escanear papeles o sube imágenes y PDF existentes.</p>
          </div>
        )}

        <ol className="page-grid">
          {pages.map((p, i) => (
            <PageCard key={p.id} page={p} index={i} total={pages.length} onEdit={() => setEditing(p.id)} />
          ))}
        </ol>

        {errors.length > 0 && <div className="alert" role="alert">{errors.map((e, i) => <p key={i}>{e}</p>)}</div>}

        {pdf && pdfUrl && (
          <section className="card result">
            <strong>PDF listo</strong>
            <span className="muted">{pdf.name} · {(pdf.blob.size / 1024 / 1024).toFixed(1)} MB</span>
            <div className="row">
              <a className="btn primary" href={pdfUrl} download={pdf.name}>Descargar</a>
              <a className="btn" href={pdfUrl} target="_blank" rel="noreferrer">Ver</a>
              {canShare && <button className="btn" onClick={share}>Compartir…</button>}
            </div>
          </section>
        )}
      </main>

      <footer className="actionbar">
        <button className="btn" onClick={openCamera} disabled={!!busy}>📷 Cámara</button>
        <button className="btn" onClick={() => fileInput.current?.click()} disabled={!!busy}>📁 Archivos</button>
        <button className="btn primary" onClick={generate} disabled={!!busy || pages.length === 0}>Generar PDF</button>
      </footer>

      <input ref={fileInput} type="file" hidden multiple accept="image/*,application/pdf"
        onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
      <input ref={cameraInput} type="file" hidden accept="image/*" capture="environment"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) run('Procesando foto…', () => onCameraPhoto(f))
        }} />

      {busy && <div className="busy" role="status"><div className="spinner" />{busy}</div>}

      {camera && (
        <CameraCapture
          onCapture={onCameraPhoto}
          onClose={() => setCamera(false)}
          onUnavailable={() => { setCamera(false); cameraInput.current?.click() }}
        />
      )}
      {editingPage && <PageEditor page={editingPage} onClose={() => { setEditing(undefined); setPdf(undefined) }} />}
    </div>
  )
}
