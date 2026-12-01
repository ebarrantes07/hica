import type { ClaimOverview, ClaimStatus } from '../data/types'
import { fold } from './format'

export interface ClaimFilter {
  text: string
  /** 'all' or a year like '2026'. */
  year: string
  status: ClaimStatus | 'all' | 'pendientes'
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

export function filterClaims(claims: ClaimOverview[], f: ClaimFilter): ClaimOverview[] {
  const words = fold(f.text).split(/\s+/).filter(Boolean)
  return claims.filter((c) => {
    if (f.year !== 'all' && claimYear(c) !== f.year) return false
    if (f.status === 'pendientes' ? !['presentado', 'en_tramite'].includes(c.status) : f.status !== 'all' && c.status !== f.status) return false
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
