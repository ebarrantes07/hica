import { expect, it } from 'vitest'
import { defaultInsurer, isUntouched } from './newClaims'
import type { Claim } from './types'

const ins = (id: string, archived = false) => ({ id, archived })
const claim = (insurer_id: string | null, created_at: string) => ({ insurer_id, created_at })

it('uses the only insurer, even without previous claims', () => {
  expect(defaultInsurer([ins('a'), ins('vieja', true)], [claim('vieja', '2026-05-01')])).toBe('a')
})
it('with several, uses the last one used that is still active', () => {
  const claims = [claim('a', '2026-01-01'), claim('b', '2026-03-01'), claim(null, '2026-04-01'), claim('vieja', '2026-05-01')]
  expect(defaultInsurer([ins('a'), ins('b'), ins('vieja', true)], claims)).toBe('b')
  expect(defaultInsurer([ins('a'), ins('b')], [])).toBeNull()
  expect(defaultInsurer([], [])).toBeNull()
})
it('knows when a new claim was left as it was born', () => {
  const born = { title: '', patient_id: null, insurer_id: 'a', service_date: '2026-12-23', status: 'borrador', total_amount: 0 } as Claim
  expect(isUntouched(born, { ...born, updated_at: 'x' })).toBe(true)
  expect(isUntouched(born, { ...born, notes: 'hola' })).toBe(false)
  expect(isUntouched(born, { ...born, total_amount: 10 })).toBe(false)
  expect(isUntouched(born, { ...born, service_date: '2026-12-01' })).toBe(false)
})
