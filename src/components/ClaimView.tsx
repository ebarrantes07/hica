import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as api from '../data/api'
import { keys, useCatalog, useClaim, useItems, usePages, useRefreshClaim } from '../data/queries'
import { dropIfUntouched } from '../data/newClaims'
import { dismissSaveStatus, trackSave } from '../data/saveStatus'
import type { Claim, ClaimPage } from '../data/types'
import { STATUSES, STATUS_LABELS } from '../data/types'
import { useUploadQueue } from '../data/uploadQueue'
import { navigate } from '../hooks'
import { formatMoney, formatPercent, reimbursedRatio } from '../lib/format'
import { addImagePage, addPdfPage, isPdfFile } from '../lib/pages'
import { CameraCapture } from './CameraCapture'
import { CatalogSelect } from './Catalogs'
import { AmountInput, TextField } from './fields'
import { ClaimHistory } from './ClaimHistory'
import { ItemsEditor } from './ItemsEditor'
import { PageEditor } from './PageEditor'
import { PagesGrid } from './PagesGrid'
import { PdfPanel } from './PdfPanel'
import { SaveStatus } from './SaveStatus'
import { useCameraSession } from './useCameraSession'

function useSaveClaim(claimId: string) {
  const qc = useQueryClient()
  return (patch: api.ClaimPatch) => trackSave(async () => {
    const updated = await api.updateClaim(claimId, patch)
    qc.setQueryData(keys.claim(claimId), updated)
    qc.invalidateQueries({ queryKey: keys.claims })
    if ('status' in patch) qc.invalidateQueries({ queryKey: keys.history(claimId) })
  })
}

function StatusPanel({ claim, save }: { claim: Claim; save: (p: api.ClaimPatch) => Promise<boolean> }) {
  const ratio = reimbursedRatio(claim.paid_amount, claim.total_amount)
  const uncovered = claim.paid_amount !== null ? Math.max(0, Number(claim.total_amount) - Number(claim.paid_amount)) : null
  return (
    <section className="card meta">
      <label>
        Estado
        <select aria-label="Estado" className={`status-select st-${claim.status}`} value={claim.status}
          onChange={(e) => save({ status: e.target.value as Claim['status'] })}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
      </label>
      {claim.status !== 'borrador' && (
        <TextField label="Fecha de presentación" type="date" value={claim.submitted_at} onCommit={(v) => save({ submitted_at: v })} />
      )}
      <TextField label="N.º de referencia de la aseguradora" value={claim.insurer_ref} placeholder="Ej. 2026-004512"
        onCommit={(v) => save({ insurer_ref: v })} />
      {claim.status === 'pagado' && (
        <>
          <AmountInput label="Monto pagado" value={claim.paid_amount} onCommit={(v) => save({ paid_amount: v })} />
          <TextField label="Fecha de pago" type="date" value={claim.paid_at} onCommit={(v) => save({ paid_at: v })} />
          <div className="reimbursed span-all" aria-live="polite">
            <strong>Reembolsado: {formatPercent(ratio)}</strong>
            {uncovered !== null && <span className="muted"> · No cubierto: {formatMoney(uncovered, claim.currency)}</span>}
            {claim.paid_amount === null && <span className="muted"> · Escribe el monto pagado para calcularlo</span>}
          </div>
        </>
      )}
      {claim.status === 'rechazado' && (
        <TextField label="Motivo del rechazo" multiline value={claim.rejection_reason} onCommit={(v) => save({ rejection_reason: v })} />
      )}
    </section>
  )
}

export function ClaimView({ claimId }: { claimId: string }) {
  const qc = useQueryClient()
  const { data: claim, error: claimError, isPending } = useClaim(claimId)
  const { data: items } = useItems(claimId)
  const { data: pagesData } = usePages(claimId)
  const { data: patients } = useCatalog('patients')
  const { data: doctors } = useCatalog('doctors')
  const { data: insurers } = useCatalog('insurers')
  const refresh = useRefreshClaim(claimId)
  const save = useSaveClaim(claimId)
  const queue = useUploadQueue(claimId)
  const pagesChanged = () => {
    qc.invalidateQueries({ queryKey: keys.pages(claimId) })
    qc.invalidateQueries({ queryKey: keys.claims })
  }
  const camera = useCameraSession(claimId, queue, pagesChanged)
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState<string>()
  const [title, setTitle] = useState<string>()

  useLayoutEffect(() => { window.scrollTo(0, 0) }, [])

  // A claim created by mistake and left empty should not stay in the list.
  useEffect(() => () => {
    dismissSaveStatus()
    setTimeout(() => {
      if (window.location.hash.includes(claimId)) return
      dropIfUntouched(claimId).then((dropped) => { if (dropped) qc.invalidateQueries({ queryKey: keys.claims }) }).catch(() => {})
    }, 0)
  }, [claimId, qc])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (queue.pending > 0) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [queue.pending])

  if (isPending) return <main className="content"><p>Cargando…</p></main>
  if (claimError) return <main className="content"><p className="alert">{claimError.message}</p></main>
  if (!claim) return <main className="content"><p>Reclamo no encontrado. <a href="#/">Volver</a></p></main>

  const pages = pagesData ?? []
  const editingPage = editing ? pages.find((p) => p.id === editing) : undefined
  const patient = patients?.find((p) => p.id === claim.patient_id)
  const doctor = doctors?.find((d) => d.id === claim.doctor_id)
  const insurer = insurers?.find((i) => i.id === claim.insurer_id)
  const itemsTotal = items?.reduce((s, i) => s + Number(i.amount), 0) ?? Number(claim.total_amount)

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return
    for (const f of [...files]) {
      queue.add(
        () => isPdfFile(f)
          ? addPdfPage(claimId, f, f.name)
          : addImagePage(claimId, { blob: f, name: f.name, source: 'archivo', detect: false }),
        pagesChanged,
      )
    }
  }

  const openCamera = () => {
    if (typeof navigator.mediaDevices?.getUserMedia === 'function') camera.start()
    else cameraInput.current?.click()
  }

  const remove = async () => {
    if (!confirm('¿Eliminar este reclamo con todas sus páginas y líneas? No se puede deshacer.')) return
    try {
      await api.deleteClaim(claimId)
      await qc.invalidateQueries({ queryKey: keys.claims })
      navigate('/')
    } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <>
      <div className="subbar">
        <button className="icon-btn" onClick={() => navigate('/')} aria-label="Volver a la lista">←</button>
        <input
          className="title-input"
          value={title ?? claim.title}
          placeholder={[patient?.name, doctor?.name].filter(Boolean).join(' — ') || 'Nombre del reclamo (opcional)'}
          aria-label="Nombre del reclamo"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={async () => {
            // Keep what was typed when it could not be saved.
            if (title === undefined || title.trim() === claim.title || await save({ title: title.trim() })) setTitle(undefined)
          }}
        />
        <button className="icon-btn danger" onClick={remove} aria-label="Eliminar reclamo" title="Eliminar reclamo">🗑</button>
      </div>

      <main className="content">
        <h2 className="section-title">Datos de la atención</h2>
        <section className="card meta">
          <CatalogSelect table="patients" label="Paciente" value={claim.patient_id} onChange={(v) => save({ patient_id: v })} />
          <CatalogSelect table="doctors" label="Doctor" value={claim.doctor_id} onChange={(v) => save({ doctor_id: v })} />
          <TextField label="Fecha de atención" type="date" value={claim.service_date} onCommit={(v) => save({ service_date: v })} />
          <CatalogSelect table="insurers" label="Aseguradora" value={claim.insurer_id} onChange={(v) => save({ insurer_id: v })} />
          <TextField label="Notas" multiline value={claim.notes} onCommit={(v) => save({ notes: v })} />
        </section>

        <h2 className="section-title">
          Detalle del monto <span className="muted">· Total {formatMoney(itemsTotal, claim.currency)}</span>
        </h2>
        <ItemsEditor claim={claim} items={items ?? []} pages={pages} onChanged={refresh} />

        <h2 className="section-title">Estado del reclamo</h2>
        <StatusPanel claim={claim} save={save} />

        <PagesGrid
          pages={pages}
          pending={queue.pending}
          onEdit={(p: ClaimPage) => setEditing(p.id)}
          onChanged={pagesChanged}
        />
        {queue.errors.length > 0 && (
          <div className="alert" role="alert">
            {queue.errors.map((e, i) => <p key={i}>{e}</p>)}
            <button className="link-btn" onClick={queue.clearErrors}>Cerrar</button>
          </div>
        )}

        <PdfPanel claim={claim} pages={pages} items={items} patient={patient} doctor={doctor} insurer={insurer}
          busyUploading={queue.pending > 0} onStatus={(s) => save({ status: s })} />

        <ClaimHistory claimId={claimId} />
      </main>

      <SaveStatus />
      <footer className="actionbar">
        <button className="btn" onClick={openCamera}>📷 Cámara</button>
        <button className="btn" onClick={() => fileInput.current?.click()}>📁 Archivos</button>
      </footer>

      <input ref={fileInput} type="file" hidden multiple accept="image/*,application/pdf"
        onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
      <input ref={cameraInput} type="file" hidden accept="image/*" capture="environment"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) camera.shoot(f, 'otro')
        }} />

      {camera.open && (
        <CameraCapture
          onCapture={camera.shoot}
          pending={queue.pending}
          shots={camera.shots}
          onRemove={camera.removeShot}
          onDone={camera.finish}
          onDiscard={camera.discard}
          onUnavailable={() => { camera.finish(); cameraInput.current?.click() }}
        />
      )}
      {editingPage && (
        <PageEditor page={editingPage} onClose={() => setEditing(undefined)} onSaved={pagesChanged} />
      )}
    </>
  )
}
