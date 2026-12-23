import type { ClaimPatch } from '../data/api'
import type { Claim, ClaimStatus } from '../data/types'
import { daysBetween, todayIso } from './format'

/** From this many days on, a claim without an answer is worth asking about. */
export const LATE_DAYS = 30

/** Days since a claim was submitted, while the insurer hasn't answered; null for the rest. */
export function waitingDays(c: Pick<Claim, 'status' | 'submitted_at'>, today = todayIso()): number | null {
  if ((c.status !== 'presentado' && c.status !== 'en_tramite') || !c.submitted_at) return null
  return Math.max(0, daysBetween(c.submitted_at, today))
}

export const isLate = (c: Pick<Claim, 'status' | 'submitted_at'>, today?: string) => (waitingDays(c, today) ?? 0) > LATE_DAYS

export function waitingText(days: number): string {
  return days === 0 ? 'Presentado hoy' : `Esperando hace ${days} ${days === 1 ? 'día' : 'días'}`
}

/** Marked as paid, but without the amount: it counts as nothing reimbursed until it is filled in. */
export const missingPayment = (c: Pick<Claim, 'status' | 'paid_amount'>) => c.status === 'pagado' && c.paid_amount === null

/**
 * Changes the status and fills in the dates that go with it, in the device's time zone
 * (the database would use UTC, already the next day during the evening in Costa Rica).
 */
export function statusPatch(c: Pick<Claim, 'submitted_at' | 'paid_at'>, status: ClaimStatus, today = todayIso()): ClaimPatch {
  return {
    status,
    ...(status !== 'borrador' && !c.submitted_at && { submitted_at: today }),
    ...(status === 'pagado' && !c.paid_at && { paid_at: today }),
  }
}
