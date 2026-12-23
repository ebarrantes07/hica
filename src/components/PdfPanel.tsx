import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import * as api from '../data/api'
import { keys, useCatalog, useExports, usePages, useSavedPdf } from '../data/queries'
import type { Claim, ClaimItem, ClaimPage, ClaimStatus, Doctor, ExportChannel, Insurer, Patient } from '../data/types'
import { useObjectUrl } from '../hooks'
import { claimEmail } from '../lib/claimEmail'
import { formatDate, formatMoney } from '../lib/format'
import { pdfSourcePath } from '../lib/pages'
import { buildClaimPdf, pdfFileName } from '../lib/pdf'
import { pdfSignature, savePdf, signatureHash } from '../lib/savedPdf'
import { PdfBlobViewer, PdfViewer } from './PdfViewer'
import { SendEmailDialog } from './SendEmailDialog'

/** Default order for the PDF: claim form first, then prescriptions, invoices, results, other. */
const CATEGORY_ORDER = ['formulario', 'receta', 'factura', 'resultado', 'otro'] as const

interface Built {
  blob: Blob
  name: string
  pageCount: number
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
  view: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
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
  const [emailing, setEmailing] = useState(false)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [pdf, setPdf] = useState<Built>()
  const [sorted, setSorted] = useState(true)
  const url = useObjectUrl(pdf?.blob)

  const byType = [...pages].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.position - b.position)
  const ordered = sorted ? byType : pages

  // The PDF is stale as soon as the pages, or their order, change.
  const signature = pdfSignature(ordered)
  const [builtFor, setBuiltFor] = useState<string>()
  const current = pdf && builtFor === signature ? pdf : undefined

  // What was generated before, kept with the claim; older claims may only have the copy that was sent.
  const pagesReady = usePages(claim.id).isSuccess
  const { data: saved } = useSavedPdf(claim.id)
  const { data: exports } = useExports(claim.id)
  const sent = saved === null ? exports?.find((e) => e.file_path) : undefined
  const savedSignature = pdfSignature(saved?.order === 'manual' ? pages : byType)
  const upToDate = !!saved && saved.hash === signatureHash(savedSignature)
  const previous = saved ?? (sent && { path: sent.file_path!, name: sent.file_name ?? 'PDF' })
  const [viewing, setViewing] = useState<'current' | 'previous'>()
  const closeViewer = () => setViewing(undefined)
  const totalPages = pages.reduce((n, p) => n + (p.kind === 'pdf' ? p.pdf_page_count ?? 0 : 1), 0)

  const generate = async () => {
    setBusy('Armando el PDF…'); setError(undefined)
    try {
      const parts = await Promise.all(ordered.map(async (p) => ({ kind: p.kind, name: p.name, blob: await api.getBlob(pdfSourcePath(p)) })))
      const title = claim.title || [patientName, doctorName].filter(Boolean).join(' — ') || 'Reclamo'
      const bytes = await buildClaimPdf(parts, title)
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
      const name = pdfFileName({ date: claim.service_date, patient: patientName, doctor: doctorName, title: claim.title })
      setPdf({ blob, pageCount: totalPages, name })
      setBuiltFor(signature)
      // In the background: the PDF can already be viewed and sent.
      savePdf(claim.id, blob, name, signature, sorted ? 'type' : 'manual').then(
        (s) => qc.setQueryData(keys.savedPdf(claim.id), s),
        (e) => setError(`El PDF está listo, pero no se pudo guardar para verlo después. ${e instanceof Error ? e.message : String(e)}`),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(undefined)
    }
  }

  /** Brings back the saved PDF, still up to date, to send or share it without generating it again. */
  const reuse = async () => {
    if (!saved) return
    setBusy('Abriendo el PDF…'); setError(undefined)
    try {
      const blob = await api.getBlob(saved.path)
      setPdf({ blob, pageCount: totalPages, name: saved.name })
      setSorted(saved.order === 'type')
      setBuiltFor(savedSignature)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(undefined)
    }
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
      setError('No se pudo compartir. Descarga el PDF y adjúntalo a mano.')
      return
    }
    await record('compartir')
    if (claim.status === 'borrador') onStatus('presentado')
  }

  return (
    <section className="card pdf-panel">
      <div className="pdf-head">
        <div>
          <strong>PDF del reclamo</strong>
          <p className="muted">
            {pages.length} {pages.length === 1 ? 'documento' : 'documentos'} · Total {formatMoney(claim.total_amount, claim.currency)}
          </p>
        </div>
        <button className="btn primary" onClick={generate} disabled={!!busy || pages.length === 0 || busyUploading}>
          {busy ?? (current || previous ? 'Volver a generar' : 'Generar PDF')}
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={sorted} onChange={(e) => setSorted(e.target.checked)} />
        Ordenar por tipo (formulario, recetas, facturas, resultados)
      </label>
      {busyUploading && <p className="muted">Espera a que terminen de subir las páginas.</p>}
      {previous && !current && (
        <div className="result">
          <span className="muted">
            {saved ? `Generado el ${formatDate(new Date(saved.createdAt).toISOString())}` : `Copia guardada del ${formatDate(sent!.created_at)}`} · {previous.name}
          </span>
          <div className="row">
            <button className="btn" onClick={() => setViewing('previous')}>Ver PDF</button>
            {upToDate && <button className="btn" onClick={reuse} disabled={!!busy || busyUploading}>Enviar o compartir</button>}
          </div>
          {saved && pagesReady && !upToDate && <span className="muted">Los documentos o su orden cambiaron después de generarlo. Vuelve a generarlo para incluir los cambios.</span>}
        </div>
      )}
      {pdf && !current && !previous && <p className="muted">Cambiaron los documentos; vuelve a generar el PDF.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {current && url && (
        <div className="result">
          <span className="muted">{current.name} · {current.pageCount} págs. · {(current.blob.size / 1024 / 1024).toFixed(1)} MB</span>
          <button className="btn primary send-btn" onClick={() => setEmailing(true)}>
            ✉️ Enviar por correo{insurer ? ` a ${insurer.name}` : ''}
          </button>
          <div className="row center icon-row">
            {canShare && (
              <button className="icon-btn labeled" onClick={share} aria-label="Compartir" title="Compartir">
                <Icon d={ICONS.share} /><span>Compartir</span>
              </button>
            )}
            <a className="icon-btn labeled" href={url} download={current.name} onClick={() => { record('descarga') }}
              aria-label="Descargar" title="Descargar">
              <Icon d={ICONS.download} /><span>Descargar</span>
            </a>
            <button className="icon-btn labeled" onClick={() => setViewing('current')} aria-label="Ver" title="Ver">
              <Icon d={ICONS.view} /><span>Ver</span>
            </button>
          </div>
          {claim.status === 'borrador' && (
            <button className="link-btn" onClick={() => onStatus('presentado')}>Ya lo envié: marcar como presentado</button>
          )}
        </div>
      )}
      {viewing === 'current' && current && <PdfBlobViewer blob={current.blob} name={current.name} onClose={closeViewer} />}
      {viewing === 'previous' && previous && <PdfViewer path={previous.path} name={previous.name} onClose={closeViewer} />}
      {emailing && file && (
        <SendEmailDialog
          file={file}
          insurer={insurer}
          {...claimEmail({ claim, patient, doctor, items, providers, pageCount: current?.pageCount })}
          onClose={() => setEmailing(false)}
          onSent={async (to, via) => {
            await record(via === 'gmail' ? 'correo' : 'compartir', to)
            if (via === 'gmail' && claim.status === 'borrador') onStatus('presentado')
          }}
        />
      )}
    </section>
  )
}
