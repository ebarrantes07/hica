import { STATUSES, type ClaimOverview, type ClaimStatus } from '../data/types'
import { fold } from './format'
import { isLate } from './tracking'

export type StatusFilter = ClaimStatus | 'all' | 'pendientes' | 'demorados'

export interface ClaimFilter {
  text: string
  /** 'all' or a year like '2026'. */
  year: string
  status: StatusFilter
  patientId: string
}

export const EMPTY_FILTER: ClaimFilter = { text: '', year: 'all', status: 'all', patientId: '' }

/** Year a claim belongs to: date of service, or creation date when missing. */
export const claimYear = (c: Pick<ClaimOverview, 'service_date' | 'created_at'>) =>
  (c.service_date ?? c.created_at).slice(0, 4)

export function claimTitle(c: Pick<ClaimOverview, 'title' | 'patient_name' | 'doctor_name' | 'doctor_specialty'>): string {
  if (c.title.trim()) return c.title.trim()
  const who = [c.doctor_name, c.doctor_specialty].filter(Boolean).join(' · ')
  return [c.patient_name, who].filter(Boolean).join(' — ') || 'Reclamo sin datos'
}

/** Heading and second line of a claim in the list: a typed title goes first, otherwise the patient. */
export function claimLines(c: Pick<ClaimOverview, 'title' | 'patient_name' | 'doctor_name' | 'doctor_specialty'>): [string, string] {
  const who = [c.doctor_name, c.doctor_specialty].filter(Boolean).join(' · ')
  if (c.title.trim()) return [c.title.trim(), [c.patient_name, who].filter(Boolean).join(' — ')]
  return c.patient_name ? [c.patient_name, who] : [claimTitle(c), '']
}

const matchesStatus = (c: ClaimOverview, s: StatusFilter) =>
  s === 'all' ? true
    : s === 'pendientes' ? c.status === 'presentado' || c.status === 'en_tramite'
      : s === 'demorados' ? isLate(c)
        : c.status === s

/** How many claims each status button would show with the other filters applied. */
export function statusCounts(claims: ClaimOverview[], f: ClaimFilter): Record<StatusFilter, number> {
  const rest = filterClaims(claims, { ...f, status: 'all' })
  const count = (s: StatusFilter) => rest.filter((c) => matchesStatus(c, s)).length
  return Object.fromEntries((['all', 'pendientes', 'demorados', ...STATUSES] as StatusFilter[]).map((s) => [s, count(s)])) as Record<StatusFilter, number>
}

export interface StatusGroup { status: ClaimStatus; claims: ClaimOverview[]; amount: number }

/** Claims by status, in the order a claim goes through them. Empty groups are left out; amounts are CRC only. */
export function groupByStatus(claims: ClaimOverview[]): StatusGroup[] {
  return STATUSES.map((status) => {
    const own = claims.filter((c) => c.status === status)
    return { status, claims: own, amount: own.reduce((a, c) => a + (c.currency === 'CRC' ? Number(c.total_amount) : 0), 0) }
  }).filter((g) => g.claims.length > 0)
}

export function filterClaims(claims: ClaimOverview[], f: ClaimFilter): ClaimOverview[] {
  const words = fold(f.text).split(/\s+/).filter(Boolean)
  return claims.filter((c) => {
    if (f.year !== 'all' && claimYear(c) !== f.year) return false
    if (!matchesStatus(c, f.status)) return false
    if (f.patientId && c.patient_id !== f.patientId) return false
    if (words.length) {
      const hay = fold([
        c.title, c.patient_name, c.doctor_name, c.doctor_specialty, c.insurer_name, c.insurer_ref, c.notes,
      ].filter(Boolean).join(' '))
      if (!words.every((w) => hay.includes(w))) return false
    }
    return true
  })
}

export interface Totals { count: number; claimed: number; paid: number; pending: number }

/** Sums for the claims shown (CRC only; other currencies are counted but not summed). */
export function totals(claims: ClaimOverview[]): Totals {
  const t: Totals = { count: claims.length, claimed: 0, paid: 0, pending: 0 }
  for (const c of claims) {
    if (c.currency !== 'CRC' || c.status === 'borrador') continue
    t.claimed += Number(c.total_amount)
    t.paid += Number(c.paid_amount ?? 0)
    if (c.status === 'presentado' || c.status === 'en_tramite') t.pending += Number(c.total_amount)
  }
  return t
}

export function yearsOf(claims: ClaimOverview[]): string[] {
  return [...new Set(claims.map(claimYear))].sort().reverse()
}
