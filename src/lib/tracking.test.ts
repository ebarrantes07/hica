import { expect, it } from 'vitest'
import { isLate, missingPayment, statusPatch, waitingDays, waitingText } from './tracking'

const today = '2026-12-23'

it('counts days only while waiting for an answer', () => {
  expect(waitingDays({ status: 'presentado', submitted_at: '2026-11-19' }, today)).toBe(34)
  expect(waitingDays({ status: 'en_tramite', submitted_at: today }, today)).toBe(0)
  expect(waitingDays({ status: 'presentado', submitted_at: '2026-12-24' }, today)).toBe(0)
  expect(waitingDays({ status: 'presentado', submitted_at: null }, today)).toBeNull()
  expect(waitingDays({ status: 'pagado', submitted_at: '2026-11-19' }, today)).toBeNull()
  expect([0, 1, 34].map(waitingText)).toEqual(['Presentado hoy', 'Esperando hace 1 día', 'Esperando hace 34 días'])
})
it('is late after more than 30 days', () => {
  expect(isLate({ status: 'presentado', submitted_at: '2026-11-23' }, today)).toBe(false)
  expect(isLate({ status: 'presentado', submitted_at: '2026-11-22' }, today)).toBe(true)
  expect(isLate({ status: 'borrador', submitted_at: '2026-01-01' }, today)).toBe(false)
})
it('tells a payment without amount from a payment of zero', () => {
  expect(missingPayment({ status: 'pagado', paid_amount: null })).toBe(true)
  expect(missingPayment({ status: 'pagado', paid_amount: 0 })).toBe(false)
  expect(missingPayment({ status: 'presentado', paid_amount: null })).toBe(false)
})
it('fills in only the dates that are missing', () => {
  expect(statusPatch({ submitted_at: null, paid_at: null }, 'presentado', today)).toEqual({ status: 'presentado', submitted_at: today })
  expect(statusPatch({ submitted_at: '2026-11-01', paid_at: null }, 'pagado', today)).toEqual({ status: 'pagado', paid_at: today })
  expect(statusPatch({ submitted_at: null, paid_at: null }, 'borrador', today)).toEqual({ status: 'borrador' })
})
