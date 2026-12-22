import { describe, expect, it } from 'vitest'
import type { ClaimOverview } from '../data/types'
import { claimsOfYear, groupBy, niceMax, yearMetrics, type MetricItem } from './metrics'

const base: ClaimOverview = {
  id: '1', owner_id: 'u', created_at: '2026-02-01T10:00:00Z', updated_at: '2026-02-01T10:00:00Z', title: '',
  patient_id: 'p1', doctor_id: 'd1', insurer_id: null, service_date: '2026-01-15', currency: 'CRC',
  total_amount: 100000, insurer_ref: null, status: 'pagado', submitted_at: '2026-01-20', paid_amount: 80000,
  paid_at: '2026-02-09', rejection_reason: null, notes: null, patient_name: 'Ana', doctor_name: 'Dr. Mora',
  doctor_specialty: 'Cardiología', insurer_name: null, page_count: 1, cover_thumb_path: null,
}
const unpaid = { paid_amount: null, paid_at: null }
const claims: ClaimOverview[] = [
  base,
  { ...base, ...unpaid, id: '2', patient_id: 'p2', patient_name: 'Luis', service_date: '2026-03-02', status: 'presentado', total_amount: 60000 },
  { ...base, ...unpaid, id: '3', service_date: '2026-03-30', status: 'rechazado', total_amount: 40000, doctor_id: null, doctor_name: null, doctor_specialty: null },
  { ...base, ...unpaid, id: '4', status: 'borrador', total_amount: 9999 },
  { ...base, id: '5', currency: 'USD', total_amount: 300, paid_amount: 200, paid_at: '2026-01-30' },
  { ...base, id: '6', service_date: '2027-01-01' },
]
const y2026 = claimsOfYear(claims, '2026')

describe('yearMetrics', () => {
  const m = yearMetrics(y2026)
  it('sums submitted CRC claims and leaves drafts and dollars out', () => {
    expect(m).toMatchObject({ claimed: 200000, paid: 80000, pending: 60000, rejected: 40000, otherCurrency: 1 })
  })
  it('gives the reimbursed share over everything and over answered claims', () => {
    expect(m.ratio).toBeCloseTo(0.4)
    expect(m.resolvedRatio).toBeCloseTo(80 / 140)
  })
  it('averages the days from submission to payment', () => {
    expect(m.daysToPay).toBe(15) // 20 and 10 days
  })
  it('ignores a payment dated before the submission', () => {
    expect(yearMetrics([{ ...base, paid_at: '2026-01-01' }]).daysToPay).toBeNull()
  })
  it('counts by status and places amounts in the month of service', () => {
    expect(m.byStatus).toEqual({ borrador: 1, presentado: 1, en_tramite: 0, pagado: 2, rechazado: 1 })
    expect(m.months[0]).toEqual({ claimed: 100000, paid: 80000 })
    expect(m.months[2]).toEqual({ claimed: 100000, paid: 0 })
  })
  it('has no ratio without claims', () => {
    expect(yearMetrics([])).toMatchObject({ claimed: 0, ratio: null, resolvedRatio: null, daysToPay: null })
  })
})

describe('groupBy', () => {
  it('groups by patient, largest first', () => {
    expect(groupBy(y2026, [], 'paciente').map((g) => [g.label, g.claimed, g.paid])).toEqual([['Ana', 140000, 80000], ['Luis', 60000, 0]])
  })
  it('names the group of claims without a doctor', () => {
    expect(groupBy(y2026, [], 'especialidad').map((g) => g.label)).toEqual(['Cardiología', 'Sin especialidad'])
    expect(groupBy(y2026, [], 'doctor').map((g) => g.label)).toEqual(['Dr. Mora', 'Sin doctor'])
  })
  it('splits each payment between the lines in proportion', () => {
    const items: MetricItem[] = [
      { claim_id: '1', kind: 'consulta', amount: 75000 },
      { claim_id: '1', kind: 'medicamento', amount: 25000 },
      { claim_id: '2', kind: 'consulta', amount: 60000 },
      { claim_id: '4', kind: 'examen', amount: 9999 }, // draft
      { claim_id: '6', kind: 'examen', amount: 100000 }, // another year
    ]
    expect(groupBy(y2026, items, 'gasto').map((g) => [g.label, g.claimed, g.paid])).toEqual([
      ['Consulta', 135000, 60000], ['Medicamentos', 25000, 20000],
    ])
  })
})

it('niceMax rounds up to 1, 2 or 5', () => {
  expect([0, 1, 130000, 200000, 210000, 730000].map(niceMax)).toEqual([1, 1, 200000, 200000, 500000, 1000000])
})
