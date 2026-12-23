import { describe, expect, it } from 'vitest'
import type { ClaimOverview } from '../data/types'
import { EMPTY_FILTER, claimLines, claimTitle, filterClaims, groupByStatus, statusCounts, totals, yearsOf } from './claimFilter'

const base: ClaimOverview = {
  id: '1', owner_id: 'u', created_at: '2026-02-01T10:00:00Z', updated_at: '2026-02-01T10:00:00Z', title: '',
  patient_id: 'p1', doctor_id: 'd1', insurer_id: null, service_date: '2026-01-15', currency: 'CRC',
  total_amount: 50000, insurer_ref: 'INS-778', status: 'presentado', submitted_at: null, paid_amount: null,
  paid_at: null, rejection_reason: null, notes: null, patient_name: 'Ana Pérez', doctor_name: 'Dr. Mora',
  doctor_specialty: 'Cardiología', insurer_name: 'Aseguradora X', page_count: 3, cover_thumb_path: null,
}
const claims: ClaimOverview[] = [
  base,
  { ...base, id: '2', patient_id: 'p2', patient_name: 'Luis', service_date: '2027-03-01', status: 'pagado', paid_amount: 30000, total_amount: 40000, doctor_specialty: 'Pediatría' },
  { ...base, id: '3', service_date: null, created_at: '2026-05-05T00:00:00Z', status: 'borrador', total_amount: 9999 },
  { ...base, id: '4', status: 'rechazado', currency: 'USD', total_amount: 100 },
]
const ids = (cs: ClaimOverview[]) => cs.map((c) => c.id)

describe('filterClaims', () => {
  it('returns all with the empty filter', () => {
    expect(ids(filterClaims(claims, EMPTY_FILTER))).toEqual(['1', '2', '3', '4'])
  })
  it('filters by year using the creation date when there is no service date', () => {
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, year: '2026' }))).toEqual(['1', '3', '4'])
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, year: '2027' }))).toEqual(['2'])
  })
  it('filters by status, pending and patient', () => {
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, status: 'pagado' }))).toEqual(['2'])
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, status: 'pendientes' }))).toEqual(['1'])
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, patientId: 'p2' }))).toEqual(['2'])
  })
  it('filters claims waiting for more than 30 days', () => {
    const old = { ...base, id: '5', submitted_at: '2020-01-01' }
    expect(ids(filterClaims([...claims, old, { ...old, id: '6', status: 'pagado' }], { ...EMPTY_FILTER, status: 'demorados' }))).toEqual(['5'])
  })
  it('searches text without accents and across fields', () => {
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, text: 'cardiologia ana' }))).toEqual(['1', '3', '4'])
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, text: 'ins-778 pediatria' }))).toEqual(['2'])
    expect(ids(filterClaims(claims, { ...EMPTY_FILTER, text: 'nadie' }))).toEqual([])
  })
})

describe('status buttons and groups', () => {
  it('counts each status with the other filters applied, ignoring the chosen status', () => {
    expect(statusCounts(claims, { ...EMPTY_FILTER, year: '2026', status: 'pagado' })).toEqual({
      all: 3, pendientes: 1, demorados: 0, borrador: 1, presentado: 1, en_tramite: 0, pagado: 0, rechazado: 1,
    })
  })
  it('groups in workflow order, without empty groups, adding up CRC only', () => {
    expect(groupByStatus(claims).map((g) => [g.status, ids(g.claims), g.amount])).toEqual([
      ['borrador', ['3'], 9999], ['presentado', ['1'], 50000], ['pagado', ['2'], 40000], ['rechazado', ['4'], 0],
    ])
  })
  it('splits a claim into heading and second line', () => {
    expect(claimLines(base)).toEqual(['Ana Pérez', 'Dr. Mora · Cardiología'])
    expect(claimLines({ ...base, title: 'Mi título' })).toEqual(['Mi título', 'Ana Pérez — Dr. Mora · Cardiología'])
    expect(claimLines({ ...base, patient_name: null })).toEqual(['Dr. Mora · Cardiología', ''])
  })
})

describe('totals and helpers', () => {
  it('sums CRC claims that were submitted', () => {
    expect(totals(claims)).toEqual({ count: 4, claimed: 90000, paid: 30000, pending: 50000 })
  })
  it('lists years newest first', () => {
    expect(yearsOf(claims)).toEqual(['2027', '2026'])
  })
  it('builds a title when none was typed', () => {
    expect(claimTitle(base)).toBe('Ana Pérez — Dr. Mora · Cardiología')
    expect(claimTitle({ ...base, title: 'Mi título' })).toBe('Mi título')
    expect(claimTitle({ ...base, patient_name: null, doctor_name: null, doctor_specialty: null })).toBe('Reclamo sin datos')
  })
})
