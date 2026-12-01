import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import * as api from '../data/api'
import { keys } from '../data/queries'
import type { Claim, ClaimPage, ClaimStatus, ExportChannel } from '../data/types'
import { useObjectUrl } from '../hooks'
import { formatMoney } from '../lib/format'
import { pdfSourcePath } from '../lib/pages'
import { buildClaimPdf, pdfFileName } from '../lib/pdf'

/** Default order for the PDF: claim form first, then invoices, prescriptions, results, other. */
const CATEGORY_ORDER = ['formulario', 'factura', 'receta', 'resultado', 'otro'] as const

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

export function PdfPanel({ claim, pages, patientName, doctorName, busyUploading, onStatus }: {
  claim: Claim
  pages: ClaimPage[]
  patientName?: string
  doctorName?: string
  busyUploading: boolean
  onStatus: (s: ClaimStatus) => void
}) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [pdf, setPdf] = useState<Built>()
  const [sorted, setSorted] = useState(false)
  const url = useObjectUrl(pdf?.blob)

  // The PDF is stale as soon as the pages change.
  const signature = pages.map((p) => `${p.id}:${p.processed_path ?? p.original_path}`).join('|') + sorted
  const [builtFor, setBuiltFor] = useState<string>()
  const current = pdf && builtFor === signature ? pdf : undefined

  const ordered = sorted
    ? [...pages].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.position - b.position)
    : pages

  const generate = async () => {
    setBusy('Armando el PDF…'); setError(undefined)
    try {
      const parts = await Promise.all(ordered.map(async (p) => ({ kind: p.kind, name: p.name, blob: await api.getBlob(pdfSourcePath(p)) })))
      const title = claim.title || [patientName, doctorName].filter(Boolean).join(' — ') || 'Reclamo'
      const bytes = await buildClaimPdf(parts, title)
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
      const pageCount = pages.reduce((n, p) => n + (p.kind === 'pdf' ? p.pdf_page_count ?? 0 : 1), 0)
      setPdf({ blob, pageCount, name: pdfFileName({ date: claim.service_date, patient: patientName, doctor: doctorName, title: claim.title }) })
      setBuiltFor(signature)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(undefined)
    }
  }

  /** Keeps a copy of what was sent/downloaded and logs it. Never blocks the user if it fails. */
  const record = async (channel: ExportChannel) => {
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
        claim_id: claim.id, channel, destination: null, file_path: storedPath, file_name: current.name,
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
          {busy ?? (current ? 'Volver a generar' : 'Generar PDF')}
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={sorted} onChange={(e) => setSorted(e.target.checked)} />
        Ordenar por tipo (formulario, facturas, recetas, resultados)
      </label>
      {busyUploading && <p className="muted">Espera a que terminen de subir las páginas.</p>}
      {pdf && !current && <p className="muted">Cambiaron los documentos; vuelve a generar el PDF.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {current && url && (
        <div className="result">
          <span className="muted">{current.name} · {current.pageCount} págs. · {(current.blob.size / 1024 / 1024).toFixed(1)} MB</span>
          <div className="row">
            {canShare && <button className="btn primary" onClick={share}>Compartir…</button>}
            <a className="btn" href={url} download={current.name} onClick={() => { record('descarga') }}>Descargar</a>
            <a className="btn" href={url} target="_blank" rel="noreferrer">Ver</a>
          </div>
          {claim.status === 'borrador' && (
            <button className="link-btn" onClick={() => onStatus('presentado')}>Ya lo envié: marcar como presentado</button>
          )}
        </div>
      )}
    </section>
  )
}
