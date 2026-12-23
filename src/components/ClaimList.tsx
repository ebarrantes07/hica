import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createClaim, listCatalog } from '../data/api'
import { defaultInsurer, rememberNew } from '../data/newClaims'
import { keys, useCatalog, useClaims } from '../data/queries'
import { STATUSES, STATUS_LABELS, type ClaimOverview, type ClaimStatus } from '../data/types'
import { navigate } from '../hooks'
import {
  EMPTY_FILTER, claimLines, filterClaims, groupByStatus, statusCounts, totals, yearsOf, type ClaimFilter, type StatusFilter,
} from '../lib/claimFilter'
import { avatarColors, initials } from '../lib/avatar'
import { formatDate, formatMoney, formatPercent, reimbursedRatio, todayIso } from '../lib/format'
import { LATE_DAYS, isLate, missingPayment, waitingDays, waitingText } from '../lib/tracking'
import { countLegacyClaims, importLegacyClaims } from '../lib/legacyImport'

const FILTER_KEY = 'hica.filter'

function loadFilter(): ClaimFilter {
  try { return { ...EMPTY_FILTER, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}') } } catch { return EMPTY_FILTER }
}

const STATUS_FILTERS: [StatusFilter, string][] = [
  ['all', 'Todos'], ['pendientes', 'Pendientes'], ['demorados', `Más de ${LATE_DAYS} días`], ...STATUSES.map((s): [StatusFilter, string] => [s, STATUS_LABELS[s]]),
]

const VIEW_KEY = 'hica.listView'
interface ListView { grouped: boolean; collapsed: ClaimStatus[] }

function loadView(): ListView {
  const initial: ListView = { grouped: true, collapsed: [] }
  try { return { ...initial, ...JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') } } catch { return initial }
}

/** Totals without cents: they are for a quick look and have little room on a phone. */
const wholeMoney = (v: number) => formatMoney(Math.round(v))

/** Where the list was, to come back to the same place after opening a claim. */
let lastScroll = 0

function ClaimRow({ c, color, showStatus }: { c: ClaimOverview; color?: string; showStatus: boolean }) {
  const ratio = c.status === 'pagado' ? reimbursedRatio(c.paid_amount, c.total_amount) : null
  const [heading, detail] = claimLines(c)
  const waiting = waitingDays(c)
  return (
    <li>
      <a href={`#/reclamo/${c.id}`} className="card claim-row">
        <div className={`avatar${c.patient_name ? '' : ' none'}`} style={{ background: c.patient_name ? color : undefined }} aria-hidden>
          {initials(c.patient_name) || '?'}
        </div>
        <div className="claim-main">
          <strong>{heading}</strong>
          {detail && <span className="claim-detail">{detail}</span>}
          <span className="muted">
            {[formatDate(c.service_date), c.insurer_ref && `Ref. ${c.insurer_ref}`, `${c.page_count} ${c.page_count === 1 ? 'doc.' : 'docs.'}`]
              .filter(Boolean).join(' · ')}
          </span>
        </div>
        <div className="claim-side">
          {showStatus && <span className={`badge st-${c.status}`}>{STATUS_LABELS[c.status]}</span>}
          <strong>{formatMoney(c.total_amount, c.currency)}</strong>
          {waiting !== null && <span className={isLate(c) ? 'late' : 'muted'}>{waitingText(waiting)}</span>}
          {missingPayment(c) && <span className="late">Falta el monto pagado</span>}
          {ratio !== null && <span className="muted">Reembolsado {formatPercent(ratio)}</span>}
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
  const [view, setView] = useState<ListView>(loadView)
  const [creating, setCreating] = useState(false)

  useEffect(() => { try { sessionStorage.setItem(FILTER_KEY, JSON.stringify(filter)) } catch { /* private mode */ } }, [filter])

  useEffect(() => { try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)) } catch { /* private mode */ } }, [view])

  const restored = useRef(false)
  const loaded = !!claims
  useLayoutEffect(() => {
    if (!loaded) return
    if (!restored.current) { restored.current = true; window.scrollTo(0, lastScroll) }
    const onScroll = () => { lastScroll = window.scrollY }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [loaded])

  const set = (patch: Partial<ClaimFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const shown = filterClaims(claims ?? [], filter)
  const t = totals(shown)
  const colors = avatarColors(patients ?? [])
  const counts = statusCounts(claims ?? [], filter)
  // With a single status chosen there is nothing to group.
  const oneStatus = !['all', 'pendientes', 'demorados'].includes(filter.status)
  const grouped = view.grouped && !oneStatus
  const toggleGroup = (s: ClaimStatus, open: boolean) => setView((v) => {
    if (open !== v.collapsed.includes(s)) return v
    return { ...v, collapsed: open ? v.collapsed.filter((x) => x !== s) : [...v.collapsed, s] }
  })
  const filtered = JSON.stringify(filter) !== JSON.stringify(EMPTY_FILTER)

  const create = async () => {
    setCreating(true)
    try {
      const insurers = await qc.ensureQueryData({ queryKey: keys.catalog('insurers'), queryFn: () => listCatalog('insurers') }).catch(() => [])
      const c = await createClaim({
        service_date: todayIso(), patient_id: filter.patientId || null, insurer_id: defaultInsurer(insurers, claims ?? []),
      })
      rememberNew(c)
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
          <input type="search" className="span-all" placeholder="Buscar paciente, doctor, referencia…"
            value={filter.text} onChange={(e) => set({ text: e.target.value })} aria-label="Buscar" />
          <select value={filter.year} onChange={(e) => set({ year: e.target.value })} aria-label="Año">
            <option value="all">Año: todos</option>
            {yearsOf(claims ?? []).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <select value={filter.patientId} onChange={(e) => set({ patientId: e.target.value })} aria-label="Paciente">
            <option value="">Paciente: todos</option>
            {patients?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {claims && claims.length > 0 && (
          <div className="tabs status-tabs" role="group" aria-label="Filtrar por estado">
            {STATUS_FILTERS.filter(([s]) => s === 'all' || counts[s] > 0 || filter.status === s).map(([s, label]) => (
              <button key={s} type="button" className={`tab${filter.status === s ? ' on' : ''}`} aria-pressed={filter.status === s}
                onClick={() => set({ status: s })}>{label} <span className="tab-count">{counts[s]}</span></button>
            ))}
          </div>
        )}

        {claims && claims.length > 0 && (
          <div className="summary compact" aria-live="polite">
            <div><span className="muted">Reclamado</span><strong>{wholeMoney(t.claimed)}</strong></div>
            <div><span className="muted">Pagado</span><strong>{wholeMoney(t.paid)}</strong></div>
            <div><span className="muted">Pendiente</span><strong>{wholeMoney(t.pending)}</strong></div>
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

        {claims && claims.length > 0 && (
          <div className="list-options">
            {!oneStatus && (
              <label className="check">
                <input type="checkbox" checked={view.grouped} onChange={(e) => setView((v) => ({ ...v, grouped: e.target.checked }))} />
                Agrupar por estado
              </label>
            )}
            {filtered && <button className="link-btn" onClick={() => setFilter(EMPTY_FILTER)}>Limpiar filtros</button>}
          </div>
        )}

        {grouped ? groupByStatus(shown).map((g) => (
          <details key={g.status} className="claim-group" open={!view.collapsed.includes(g.status)}
            onToggle={(e) => toggleGroup(g.status, e.currentTarget.open)}>
            <summary>
              <span className={`group-name st-${g.status}`}>{STATUS_LABELS[g.status]}</span>
              <span className="muted">{g.claims.length}</span>
              {g.amount > 0 && <strong>{wholeMoney(g.amount)}</strong>}
            </summary>
            <ul className="claim-list">
              {g.claims.map((c) => <ClaimRow key={c.id} c={c} color={colors.get(c.patient_id ?? '')} showStatus={false} />)}
            </ul>
          </details>
        )) : (
          <ul className="claim-list">
            {shown.map((c) => <ClaimRow key={c.id} c={c} color={colors.get(c.patient_id ?? '')} showStatus />)}
          </ul>
        )}
      </main>

      <footer className="actionbar">
        <button className="btn primary wide" onClick={create} disabled={creating}>{creating ? 'Creando…' : '+ Nuevo reclamo'}</button>
      </footer>
    </>
  )
}
