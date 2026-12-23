import { useState } from 'react'
import { useAllItems, useClaims } from '../data/queries'
import { STATUSES, STATUS_LABELS } from '../data/types'
import { yearsOf } from '../lib/claimFilter'
import { formatMoney, formatPercent, reimbursedRatio } from '../lib/format'
import { claimsOfYear, groupBy, niceMax, yearMetrics, type Dimension, type MonthTotals } from '../lib/metrics'

const DIMENSIONS: Record<Dimension, string> = {
  paciente: 'Paciente', gasto: 'Tipo de gasto', especialidad: 'Especialidad', doctor: 'Doctor',
}
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

const compact = new Intl.NumberFormat('es-CR', { notation: 'compact', maximumFractionDigits: 1 })
const oneDecimal = new Intl.NumberFormat('es-CR', { maximumFractionDigits: 1 })
/** Shares and splits can leave long decimals; whole colones are enough here. */
const money = (v: number) => formatMoney(Math.round(v))

function MonthChart({ months }: { months: MonthTotals[] }) {
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(Math.max(...months.flatMap((m) => [m.claimed, m.paid])))
  const shown = active === null ? null : months[active]
  return (
    <section className="card chart-card">
      <h2>Por mes de atención</h2>
      <div className="chart-legend" aria-hidden>
        <span><i className="swatch claimed" />Reclamado</span>
        <span><i className="swatch paid" />Pagado</span>
      </div>
      <div className="chart-readout" aria-hidden>
        {shown
          ? <><strong>{money(shown.claimed)}</strong> reclamado · <strong>{money(shown.paid)}</strong> pagado en {MONTHS[active!].toLowerCase()}</>
          : 'Toca un mes para ver los montos'}
      </div>
      <div className="chart-plot">
        {[1, 0.5, 0].map((f) => (
          <div key={f} className="chart-grid" style={{ bottom: `${f * 100}%` }} aria-hidden><span>₡{compact.format(max * f)}</span></div>
        ))}
        <div className="chart-cols">
          {months.map((m, i) => (
            <button key={MONTHS[i]} type="button" className={active === i ? 'on' : undefined}
              aria-label={`${MONTHS[i]}: ${money(m.claimed)} reclamado, ${money(m.paid)} pagado`}
              onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}
              onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActive(null) }} onBlur={() => setActive(null)}>
              <i className="claimed" style={{ height: `${(m.claimed / max) * 100}%` }} />
              <i className="paid" style={{ height: `${(m.paid / max) * 100}%` }} />
            </button>
          ))}
        </div>
      </div>
      <div className="chart-months" aria-hidden>{MONTHS.map((m) => <span key={m}>{m[0]}</span>)}</div>
      <details className="history">
        <summary>Ver como tabla</summary>
        <table className="data-table">
          <thead><tr><th>Mes</th><th>Reclamado</th><th>Pagado</th></tr></thead>
          <tbody>
            {months.map((m, i) => <tr key={MONTHS[i]}><th scope="row">{MONTHS[i]}</th><td>{money(m.claimed)}</td><td>{money(m.paid)}</td></tr>)}
          </tbody>
        </table>
      </details>
    </section>
  )
}

export function MetricsScreen() {
  const { data: claims, error, isPending } = useClaims()
  const items = useAllItems()
  const [picked, setPicked] = useState<string>()
  const [dim, setDim] = useState<Dimension>('paciente')

  const years = yearsOf(claims ?? [])
  const year = picked && years.includes(picked) ? picked : years[0]

  if (!claims || !year) {
    return (
      <main className="content">
        {error && <p className="alert" role="alert">{error.message}</p>}
        {isPending && <p className="muted">Cargando…</p>}
        {claims && <div className="empty"><p>Aún no hay reclamos para medir.</p></div>}
      </main>
    )
  }

  const own = claimsOfYear(claims, year)
  const m = yearMetrics(own)
  const lastYear = String(Number(year) - 1)
  const before = yearMetrics(claimsOfYear(claims, lastYear)).ratio
  const groups = groupBy(own, items.data ?? [], dim)
  const waitingItems = dim === 'gasto' && !items.data

  return (
    <main className="content metrics">
      {error && <p className="alert" role="alert">{error.message}</p>}
      <div className="filters">
        <select value={year} onChange={(e) => setPicked(e.target.value)} aria-label="Año">
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <section className="card hero">
        <span className="muted">Reembolsado en {year}</span>
        <strong>{formatPercent(m.ratio)}</strong>
        <span className="muted">
          {m.ratio === null ? 'Aún no hay montos presentados este año.' : `${money(m.paid)} de ${money(m.claimed)} reclamados`}
        </span>
        {m.pending > 0 && m.resolvedRatio !== null && (
          <span className="muted">Sin contar lo pendiente: {formatPercent(m.resolvedRatio)}</span>
        )}
        {before !== null && <span className="muted">En {lastYear}: {formatPercent(before)}</span>}
      </section>

      <div className="summary">
        <div><span className="muted">Pendiente</span><strong>{money(m.pending)}</strong></div>
        <div><span className="muted">Rechazado</span><strong>{money(m.rejected)}</strong></div>
        <div>
          <span className="muted">Promedio hasta el pago</span>
          <strong>{m.daysToPay === null ? '—' : `${oneDecimal.format(m.daysToPay)} ${m.daysToPay === 1 ? 'día' : 'días'}`}</strong>
        </div>
      </div>

      <ul className="status-counts" aria-label="Reclamos por estado">
        {STATUSES.map((s) => <li key={s}><span className={`badge st-${s}`}>{STATUS_LABELS[s]}</span> {m.byStatus[s]}</li>)}
      </ul>
      {m.withoutPayment > 0 && (
        <p className="muted">
          {m.withoutPayment === 1 ? 'A 1 reclamo pagado le' : `A ${m.withoutPayment} reclamos pagados les`} falta el monto; mientras tanto cuentan como ₡0.
        </p>
      )}
      {m.otherCurrency > 0 && (
        <p className="muted">{m.otherCurrency === 1 ? '1 reclamo en dólares no se suma' : `${m.otherCurrency} reclamos en dólares no se suman`} en los montos.</p>
      )}

      {m.claimed > 0 && (
        <>
          <MonthChart months={m.months} />
          <section className="card chart-card">
            <h2>Porcentaje reembolsado</h2>
            <div className="tabs" role="group" aria-label="Agrupar por">
              {(Object.keys(DIMENSIONS) as Dimension[]).map((d) => (
                <button key={d} type="button" className={`tab${d === dim ? ' on' : ''}`} aria-pressed={d === dim} onClick={() => setDim(d)}>{DIMENSIONS[d]}</button>
              ))}
            </div>
            {dim === 'gasto' && items.error && <p className="alert" role="alert">{items.error.message}</p>}
            {waitingItems && !items.error && <p className="muted">Cargando…</p>}
            {!waitingItems && (
              <ul className="meters">
                {groups.map((g) => {
                  const ratio = reimbursedRatio(g.paid, g.claimed) ?? 0
                  return (
                    <li key={g.key}>
                      <span className="meter-name">{g.label}</span>
                      <strong>{formatPercent(ratio)}</strong>
                      <span className="meter" aria-hidden><i style={{ width: `${Math.min(ratio, 1) * 100}%` }} /></span>
                      <span className="muted">{money(g.paid)} de {money(g.claimed)}</span>
                    </li>
                  )
                })}
              </ul>
            )}
            {dim === 'gasto' && <p className="muted">Estimado: el pago de cada reclamo se reparte entre sus líneas según el monto.</p>}
          </section>
        </>
      )}
    </main>
  )
}
