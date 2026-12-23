import { ITEM_KIND_LABELS, type ClaimItem, type ClaimOverview, type ClaimStatus } from '../data/types'
import { claimYear, totals } from './claimFilter'
import { daysBetween } from './format'
import { missingPayment } from './tracking'

/** The only columns of claim_items the metrics need. */
export type MetricItem = Pick<ClaimItem, 'claim_id' | 'kind' | 'amount'>
export type Dimension = 'paciente' | 'gasto' | 'especialidad' | 'doctor'

export interface Group { key: string; label: string; claimed: number; paid: number }
export interface MonthTotals { claimed: number; paid: number }

export interface YearMetrics {
  claimed: number
  paid: number
  /** Submitted or in process: no answer yet. */
  pending: number
  rejected: number
  /** Paid ÷ claimed over everything submitted, 0..1. */
  ratio: number | null
  /** Same, counting only claims the insurer already answered (paid or rejected). */
  resolvedRatio: number | null
  /** Average days from submission to payment, or null when no claim has both dates. */
  daysToPay: number | null
  byStatus: Record<ClaimStatus, number>
  /** January to December. */
  months: MonthTotals[]
  /** Submitted claims in another currency, left out of the sums. */
  otherCurrency: number
  /** Marked as paid without an amount: they count as nothing reimbursed. */
  withoutPayment: number
}

const ratioOf = (paid: number, claimed: number) => (claimed > 0 ? paid / claimed : null)

/** Claims that count towards the sums: same rule as totals() in the claim list. */
const summable = (c: ClaimOverview) => c.currency === 'CRC' && c.status !== 'borrador'

export const claimsOfYear = (claims: ClaimOverview[], year: string) => claims.filter((c) => claimYear(c) === year)

/** Metrics for the claims given (already narrowed to one year). */
export function yearMetrics(claims: ClaimOverview[]): YearMetrics {
  const { claimed, paid, pending } = totals(claims)
  const byStatus: YearMetrics['byStatus'] = { borrador: 0, presentado: 0, en_tramite: 0, pagado: 0, rechazado: 0 }
  const months: MonthTotals[] = Array.from({ length: 12 }, () => ({ claimed: 0, paid: 0 }))
  const days: number[] = []
  let rejected = 0, resolvedClaimed = 0, resolvedPaid = 0, otherCurrency = 0

  for (const c of claims) {
    byStatus[c.status]++
    if (c.status === 'pagado' && c.submitted_at && c.paid_at) {
      const d = daysBetween(c.submitted_at, c.paid_at)
      if (d >= 0) days.push(d)
    }
    if (!summable(c)) {
      if (c.status !== 'borrador') otherCurrency++
      continue
    }
    const total = Number(c.total_amount), got = Number(c.paid_amount ?? 0)
    const month = months[Number((c.service_date ?? c.created_at).slice(5, 7)) - 1]
    month.claimed += total
    month.paid += got
    if (c.status === 'rechazado') rejected += total
    if (c.status === 'pagado' || c.status === 'rechazado') {
      resolvedClaimed += total
      resolvedPaid += got
    }
  }

  return {
    withoutPayment: claims.filter((c) => c.currency === 'CRC' && missingPayment(c)).length,
    claimed, paid, pending, rejected, byStatus, months, otherCurrency,
    ratio: ratioOf(paid, claimed),
    resolvedRatio: ratioOf(resolvedPaid, resolvedClaimed),
    daysToPay: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
  }
}

/**
 * Claimed and paid per patient, doctor, specialty or kind of expense, largest first.
 * The insurer pays per claim, not per line, so for 'gasto' each claim's payment is split
 * between its lines in proportion to their amounts (an estimate).
 */
export function groupBy(claims: ClaimOverview[], items: MetricItem[], dim: Dimension): Group[] {
  const groups = new Map<string, Group>()
  const add = (key: string, label: string, claimed: number, paid: number) => {
    const g = groups.get(key) ?? { key, label, claimed: 0, paid: 0 }
    g.claimed += claimed
    g.paid += paid
    groups.set(key, g)
  }

  const counted = claims.filter(summable)
  if (dim === 'gasto') {
    const byId = new Map(counted.map((c) => [c.id, c]))
    for (const i of items) {
      const c = byId.get(i.claim_id)
      if (!c) continue
      const amount = Number(i.amount)
      add(i.kind, ITEM_KIND_LABELS[i.kind], amount, amount * (ratioOf(Number(c.paid_amount ?? 0), Number(c.total_amount)) ?? 0))
    }
  } else {
    for (const c of counted) {
      const [key, label] = dim === 'paciente' ? [c.patient_id, c.patient_name ?? 'Sin paciente']
        : dim === 'doctor' ? [c.doctor_id, c.doctor_name ?? 'Sin doctor']
          : [c.doctor_specialty?.trim() || null, c.doctor_specialty?.trim() || 'Sin especialidad']
      add(key ?? '', label, Number(c.total_amount), Number(c.paid_amount ?? 0))
    }
  }
  return [...groups.values()].filter((g) => g.claimed > 0).sort((a, b) => b.claimed - a.claimed)
}

/** Smallest "round" axis maximum (1, 2 or 5 × 10ⁿ) that fits the value. */
export function niceMax(value: number): number {
  if (value <= 0) return 1
  const pow = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 5, 10].map((m) => m * pow).find((m) => m >= value)!
}
