import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createClaim } from '../data/api'
import { keys, useCatalog, useClaims, useStorageUrl } from '../data/queries'
import { STATUSES, STATUS_LABELS, type ClaimOverview } from '../data/types'
import { navigate } from '../hooks'
import { EMPTY_FILTER, claimTitle, filterClaims, totals, yearsOf, type ClaimFilter } from '../lib/claimFilter'
import { formatDate, formatMoney, formatPercent, reimbursedRatio, todayIso } from '../lib/format'
import { countLegacyClaims, importLegacyClaims } from '../lib/legacyImport'

const FILTER_KEY = 'hica.filter'

function loadFilter(): ClaimFilter {
  try { return { ...EMPTY_FILTER, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}') } } catch { return EMPTY_FILTER }
}

function ClaimRow({ c }: { c: ClaimOverview }) {
  const thumb = useStorageUrl(c.cover_thumb_path)
  const ratio = c.status === 'pagado' ? reimbursedRatio(c.paid_amount, c.total_amount) : null
  return (
    <li>
      <a href={`#/reclamo/${c.id}`} className="card claim-row">
        <div className="claim-thumb">{thumb ? <img src={thumb} alt="" /> : <span aria-hidden>📄</span>}</div>
        <div className="claim-main">
          <strong>{claimTitle(c)}</strong>
          <span className="muted">
            {[formatDate(c.service_date), c.insurer_ref && `Ref. ${c.insurer_ref}`, `${c.page_count} ${c.page_count === 1 ? 'doc.' : 'docs.'}`]
              .filter(Boolean).join(' · ')}
          </span>
        </div>
        <div className="claim-side">
          <span className={`badge st-${c.status}`}>{STATUS_LABELS[c.status]}</span>
          <strong>{formatMoney(c.total_amount, c.currency)}</strong>
          {ratio !== null && <span className="muted">Pagado {formatPercent(ratio)}</span>}
        </div>
      </a>
    </li>
  )
}

function LegacyBanner() {
  const qc = useQueryClient()
  const [count, setCount] = useState(0)
  const [progress, setProgress] = useState<string>()
  const [error, setError] = useState<string>()
  useEffect(() => { countLegacyClaims().then(setCount).catch(() => {}) }, [])
  if (!count) return null

  const run = async () => {
    setError(undefined)
    try {
      await importLegacyClaims((d, t) => setProgress(`Subiendo ${d} de ${t}…`))
      setCount(0)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      countLegacyClaims().then(setCount).catch(() => {})
    } finally {
      setProgress(undefined)
      qc.invalidateQueries({ queryKey: keys.claims })
      qc.invalidateQueries({ queryKey: keys.catalog('patients') })
    }
  }

  return (
    <div className="card banner">
      <p>Hay {count} {count === 1 ? 'reclamo guardado' : 'reclamos guardados'} solo en este dispositivo (versión de prueba).</p>
      {error && <p className="alert">{error}</p>}
      <button className="btn primary" onClick={run} disabled={!!progress}>{progress ?? 'Subirlos a la nube'}</button>
    </div>
  )
}

export function ClaimList() {
  const qc = useQueryClient()
  const { data: claims, error, isPending } = useClaims()
  const { data: patients } = useCatalog('patients')
  const [filter, setFilter] = useState<ClaimFilter>(loadFilter)
  const [creating, setCreating] = useState(false)

  useEffect(() => { try { sessionStorage.setItem(FILTER_KEY, JSON.stringify(filter)) } catch { /* private mode */ } }, [filter])

  const set = (patch: Partial<ClaimFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const shown = filterClaims(claims ?? [], filter)
  const t = totals(shown)
  const filtered = JSON.stringify(filter) !== JSON.stringify(EMPTY_FILTER)

  const create = async () => {
    setCreating(true)
    try {
      const c = await createClaim({ service_date: todayIso(), patient_id: filter.patientId || null })
      qc.invalidateQueries({ queryKey: keys.claims })
      navigate(`/reclamo/${c.id}`)
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  return (
    <>
      <main className="content">
        <LegacyBanner />
        <div className="filters">
          <input type="search" className="span-all" placeholder="Buscar paciente, doctor, especialidad, referencia…"
            value={filter.text} onChange={(e) => set({ text: e.target.value })} aria-label="Buscar" />
          <select value={filter.year} onChange={(e) => set({ year: e.target.value })} aria-label="Año">
            <option value="all">Todos los años</option>
            {yearsOf(claims ?? []).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select value={filter.status} onChange={(e) => set({ status: e.target.value as ClaimFilter['status'] })} aria-label="Estado">
            <option value="all">Todos los estados</option>
            <option value="pendientes">Pendientes de pago</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
          <select value={filter.patientId} onChange={(e) => set({ patientId: e.target.value })} aria-label="Paciente">
            <option value="">Todos los pacientes</option>
            {patients?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {filtered && <button className="link-btn" onClick={() => setFilter(EMPTY_FILTER)}>Limpiar filtros</button>}
        </div>

        {claims && claims.length > 0 && (
          <div className="summary" aria-live="polite">
            <div><span className="muted">Reclamos</span><strong>{t.count}</strong></div>
            <div><span className="muted">Reclamado</span><strong>{formatMoney(t.claimed)}</strong></div>
            <div><span className="muted">Pagado</span><strong>{formatMoney(t.paid)}</strong></div>
            <div><span className="muted">Pendiente</span><strong>{formatMoney(t.pending)}</strong></div>
          </div>
        )}

        {error && <p className="alert" role="alert">{error.message}</p>}
        {isPending && <p className="muted">Cargando…</p>}
        {claims && claims.length === 0 && (
          <div className="empty">
            <p>Aún no hay reclamos.</p>
            <p className="muted">Crea uno y agrega el formulario, las facturas y los resultados para armar el PDF.</p>
          </div>
        )}
        {claims && claims.length > 0 && shown.length === 0 && <div className="empty"><p>Ningún reclamo coincide con los filtros.</p></div>}

        <ul className="claim-list">
          {shown.map((c) => <ClaimRow key={c.id} c={c} />)}
        </ul>
      </main>

      <footer className="actionbar">
        <button className="btn primary wide" onClick={create} disabled={creating}>{creating ? 'Creando…' : '+ Nuevo reclamo'}</button>
      </footer>
    </>
  )
}
