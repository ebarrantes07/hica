import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import * as api from '../data/api'
import { keys, useCatalog, useExports, usePages, useSavedPdf } from '../data/queries'
import type { Claim, ClaimItem, ClaimPage, ClaimStatus, Doctor, ExportChannel, Insurer, Patient } from '../data/types'
import { useObjectUrl } from '../hooks'
import { claimEmail } from '../lib/claimEmail'
import { formatDate } from '../lib/format'
import { pdfSourcePath } from '../lib/pages'
import { buildClaimPdf, pdfFileName } from '../lib/pdf'
import { pdfSignature, savePdf, signatureHash } from '../lib/savedPdf'
import { Dialog } from './Dialog'
import { PdfBlobViewer, PdfViewer } from './PdfViewer'
import { SendEmailDialog } from './SendEmailDialog'

/** Default order for the PDF: claim form first, then prescriptions, invoices, results, other. */
const CATEGORY_ORDER = ['formulario', 'receta', 'factura', 'resultado', 'otro'] as const

interface Built {
  blob: Blob
  name: string
  pageCount: number
  createdAt: number
  /** Where the sent copy was stored (set on the first share/download). */
  storedPath?: string
  sha256?: string
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const ICONS = {
  share: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13',
  download: 'M21 15v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4M7 10l5 5 5-5M12 15V3',
}

export function PdfPanel({ claim, pages, items, patient, doctor, insurer, busyUploading, onStatus }: {
  claim: Claim
  pages: ClaimPage[]
  items?: ClaimItem[]
  patient?: Patient
  doctor?: Doctor
  insurer?: Insurer
  busyUploading: boolean
  onStatus: (s: ClaimStatus) => void
}) {
  const patientName = patient?.name
  const doctorName = doctor?.name
  const qc = useQueryClient()
  const { data: providers } = useCatalog('providers')
  /** Dialog open over the panel. */
  const [dialog, setDialog] = useState<'email' | 'share' | 'again'>()
  const closeDialog = () => setDialog(undefined)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [pdf, setPdf] = useState<Built>()
  const url = useObjectUrl(pdf?.blob)

  const byType = [...pages].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.position - b.position)
  const { data: saved, isPending: savedPending } = useSavedPdf(claim.id)
  // The order chosen now, or else the one the saved PDF has.
  const [sortChoice, setSorted] = useState<boolean>()
  const sorted = sortChoice ?? saved?.order !== 'manual'
  const inOrder = (byKind: boolean) => (byKind ? byType : pages)

  // The PDF is stale as soon as the pages, or their order, change.
  const signature = pdfSignature(inOrder(sorted))
  const [builtFor, setBuiltFor] = useState<string>()
  const current = pdf && builtFor === signature ? pdf : undefined

  // What was generated before, kept with the claim; older claims may only have the copy that was sent.
  const pagesReady = usePages(claim.id).isSuccess
  const { data: exports } = useExports(claim.id)
  const sent = saved === null ? exports?.find((e) => e.file_path) : undefined
  const savedSignature = pdfSignature(saved?.order === 'manual' ? pages : byType)
  const upToDate = !!saved && saved.hash === signatureHash(savedSignature)
  const previous = saved ?? (sent && { path: sent.file_path!, name: sent.file_name ?? 'PDF' })
  const [viewing, setViewing] = useState<'current' | 'previous'>()
  const closeViewer = () => setViewing(undefined)
  const totalPages = pages.reduce((n, p) => n + (p.kind === 'pdf' ? p.pdf_page_count ?? 0 : 1), 0)

  const generate = async (byKind = sorted) => {
    const ordered = inOrder(byKind)
    const signature = pdfSignature(ordered)
    setBusy('Armando el PDF…'); setError(undefined)
    try {
      const parts = await Promise.all(ordered.map(async (p) => ({ kind: p.kind, name: p.name, blob: await api.getBlob(pdfSourcePath(p)) })))
      const title = claim.title || [patientName, doctorName].filter(Boolean).join(' — ') || 'Reclamo'
      const bytes = await buildClaimPdf(parts, title)
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
      const name = pdfFileName({ date: claim.service_date, patient: patientName, doctor: doctorName, title: claim.title })
      setPdf({ blob, pageCount: totalPages, name, createdAt: Date.now() })
      setSorted(byKind)
      setBuiltFor(signature)
      // In the background: the PDF can already be viewed and sent.
      savePdf(claim.id, blob, name, signature, byKind ? 'type' : 'manual').then(
        (s) => qc.setQueryData(keys.savedPdf(claim.id), s),
        (e) => setError(`El PDF está listo, pero no se pudo guardar para verlo después. ${e instanceof Error ? e.message : String(e)}`),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(undefined)
    }
  }

  /** Opens a dialog that needs the PDF itself, bringing back the saved one when it was generated earlier. */
  const openWithPdf = async (which: 'email' | 'share') => {
    if (!current) {
      if (!saved) return
      setBusy('Abriendo…'); setError(undefined)
      try {
        const blob = await api.getBlob(saved.path)
        setPdf({ blob, pageCount: totalPages, name: saved.name, createdAt: saved.createdAt })
        setSorted(saved.order === 'type')
        setBuiltFor(savedSignature)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return
      } finally {
        setBusy(undefined)
      }
    }
    setDialog(which)
  }

  /** Keeps a copy of what was sent/downloaded and logs it. Never blocks the user if it fails. */
  const record = async (channel: ExportChannel, destination: string | null = null) => {
    if (!current) return
    try {
      let { storedPath, sha256 } = current
      if (!storedPath) {
        const uid = await api.currentUserId()
        sha256 = await sha256Hex(current.blob)
        storedPath = `${uid}/${claim.id}/envios/${Date.now()}-${current.name}`
        await api.uploadBlob(storedPath, current.blob)
        setPdf({ ...current, storedPath, sha256 })
      }
      await api.insertExport({
        claim_id: claim.id, channel, destination: destination || null, file_path: storedPath, file_name: current.name,
        file_size: current.blob.size, sha256: sha256 ?? null, page_count: current.pageCount,
      })
      qc.invalidateQueries({ queryKey: keys.exports(claim.id) })
    } catch (e) {
      console.warn('No se pudo registrar el envío', e)
    }
  }

  const file = current && new File([current.blob], current.name, { type: 'application/pdf' })
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  const share = async () => {
    if (!file) return
    try {
      await navigator.share({ files: [file], title: current!.name })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      closeDialog()
      setError('No se pudo compartir. Descarga el PDF y adjúntalo a mano.')
      return
    }
    closeDialog()
    await record('compartir')
    if (claim.status === 'borrador') onStatus('presentado')
  }

  const loading = !pagesReady || savedPending
  const ready = !!current || upToDate
  const stale = !ready && !!saved
  const day = (t: number) => formatDate(new Date(t).toISOString())
  const blocked = !!busy || busyUploading

  const sortBox = (checked: boolean, onChange: (v: boolean) => void) => (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      Ordenar por tipo (formulario, recetas, facturas, resultados)
    </label>
  )

  return (
    <section className="card pdf-panel">
      <div>
        <strong>PDF del reclamo</strong>
        <p className="pdf-state">
          {loading ? <span className="muted">Buscando el PDF…</span>
            : ready ? <><b className="st-pagado">✓ Al día</b> <span className="muted">· {totalPages} {totalPages === 1 ? 'página' : 'páginas'} · {day(current?.createdAt ?? saved!.createdAt)}</span></>
              : stale ? <><b className="st-en_tramite">Los documentos cambiaron</b> <span className="muted">· PDF del {day(saved!.createdAt)}</span></>
                : pages.length === 0 ? <span className="muted">Agrega documentos para generarlo.</span>
                  : <span className="muted">{pages.length} {pages.length === 1 ? 'documento listo' : 'documentos listos'}</span>}
        </p>
      </div>

      {!loading && (ready ? (
        <>
          <div className="pdf-actions">
            <button className="btn primary send-btn" disabled={blocked} onClick={() => openWithPdf('email')}>
              {busy ?? (insurer ? `Enviar a ${insurer.name}` : 'Enviar por correo')}
            </button>
            <button className="btn" onClick={() => setViewing(current ? 'current' : 'previous')}>Ver PDF</button>
          </div>
          <div className="pdf-links">
            <button className="link-btn" disabled={blocked} onClick={() => openWithPdf('share')}>Compartir o descargar</button>
            <button className="link-btn" disabled={blocked} onClick={() => setDialog('again')}>Volver a generar</button>
          </div>
        </>
      ) : (
        <>
          <div className="pdf-actions">
            <button className="btn primary" onClick={() => generate()} disabled={blocked || pages.length === 0}>
              {busy ?? (stale ? 'Actualizar PDF' : 'Generar PDF')}
            </button>
          </div>
          {pages.length > 1 && sortBox(sorted, setSorted)}
          {previous && (
            <button className="link-btn" onClick={() => setViewing('previous')}>
              {saved ? 'Ver el anterior' : `Ver la copia enviada el ${formatDate(sent!.created_at)}`}
            </button>
          )}
        </>
      ))}
      {busyUploading && <p className="muted">Espera a que terminen de subir los documentos.</p>}
      {error && <p className="alert" role="alert">{error}</p>}

      {viewing === 'current' && current && <PdfBlobViewer blob={current.blob} name={current.name} onClose={closeViewer} />}
      {viewing === 'previous' && previous && <PdfViewer path={previous.path} name={previous.name} onClose={closeViewer} />}
      {dialog === 'again' && <RegenerateDialog sorted={sorted} sortBox={sortBox} onClose={closeDialog} onGenerate={(v) => { closeDialog(); void generate(v) }} />}
      {dialog === 'share' && current && url && (
        <Dialog title="Compartir o descargar" onClose={closeDialog}>
          <p className="muted file-name">{current.name} · {(current.blob.size / 1024 / 1024).toFixed(1)} MB</p>
          <div className="row even">
            {canShare && <button className="btn" onClick={share}><Icon d={ICONS.share} />Compartir</button>}
            <a className="btn" href={url} download={current.name} onClick={() => { void record('descarga') }}><Icon d={ICONS.download} />Descargar</a>
          </div>
          {claim.status === 'borrador' && (
            <button className="link-btn" onClick={() => { closeDialog(); onStatus('presentado') }}>Ya lo envié: marcar como presentado</button>
          )}
        </Dialog>
      )}
      {dialog === 'email' && file && (
        <SendEmailDialog
          file={file}
          insurer={insurer}
          {...claimEmail({ claim, patient, doctor, items, providers, pageCount: current?.pageCount })}
          onClose={closeDialog}
          onSent={async (to, via) => {
            await record(via === 'gmail' ? 'correo' : 'compartir', to)
            if (via === 'gmail' && claim.status === 'borrador') onStatus('presentado')
          }}
        />
      )}
    </section>
  )
}

/** Generating again with the same documents only makes sense to change the order or the file name. */
function RegenerateDialog({ sorted, sortBox, onGenerate, onClose }: {
  sorted: boolean
  sortBox: (checked: boolean, onChange: (v: boolean) => void) => ReactNode
  onGenerate: (sorted: boolean) => void
  onClose: () => void
}) {
  const [choice, setChoice] = useState(sorted)
  return (
    <Dialog title="Volver a generar" onClose={onClose}>
      <div className="form">
        <p className="muted small">El PDF ya está al día. Genera otro si quieres cambiar el orden, o si cambiaste el paciente, el doctor o la fecha, que van en el nombre del archivo.</p>
        {sortBox(choice, setChoice)}
        <button className="btn primary" onClick={() => onGenerate(choice)}>Generar de nuevo</button>
      </div>
    </Dialog>
  )
}
