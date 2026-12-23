import { describe, expect, it } from 'vitest'
import { amountToInput, fold, formatDate, formatMoney, formatMoneyExact, formatPercent, groupAmount, parseAmount, reimbursedRatio, slug } from './format'

describe('parseAmount', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['12500', 12500],
    ['12 500', 12500],
    ['₡12 500', 12500],
    ['12.500', 12500],
    ['1.234.567', 1234567],
    ['1,234,567', 1234567],
    ['12500,5', 12500.5],
    ['12500.75', 12500.75],
    ['12.500,75', 12500.75],
    ['12,500.75', 12500.75],
    ['0,333', 0.33],
    ['abc', NaN],
  ])('%j → %s', (text, expected) => {
    expect(parseAmount(text)).toEqual(expected)
  })
})

describe('format', () => {
  it('formats colones the Costa Rican way', () => {
    expect(formatMoneyExact(1234567.5).replace(/\s/g, ' ')).toBe('₡1 234 567,50')
    expect(formatMoney(1945743.74).replace(/\s/g, ' ')).toBe('₡1 945 744')
    expect(formatMoney(12.5, 'USD')).toContain('12,50')
    expect(formatMoney(25000).replace(/\s/g, ' ')).toBe('₡25 000')
  })
  it('round-trips amounts through the input format', () => {
    expect(amountToInput(12500.5)).toBe('12500,50')
    expect(parseAmount(amountToInput(12500.5))).toBe(12500.5)
    expect(amountToInput(null)).toBe('')
  })
  it('formats dates and percentages', () => {
    expect(formatDate('2026-03-05')).toBe('5 mar 2026')
    expect(formatDate(null)).toBe('')
    expect(reimbursedRatio(80000, 100000)).toBe(0.8)
    expect(reimbursedRatio(null, 100000)).toBeNull()
    expect(reimbursedRatio(5, 0)).toBeNull()
    expect(formatPercent(0.8)).toMatch(/^80\s?%$/)
  })
  it('folds and slugs Spanish text', () => {
    expect(fold('Cardiología ÑANDÚ')).toBe('cardiologia nandu')
    expect(slug('José Pérez / Cardiología')).toBe('Jose_Perez_Cardiologia')
  })
})

it('groups typed amounts, and what it shows can be read back', () => {
  expect(groupAmount('125000,50')).toBe('125\u00a0000,50')
  expect(groupAmount('1234567')).toBe('1\u00a0234\u00a0567')
  expect(groupAmount('950')).toBe('950')
  expect(groupAmount('')).toBe('')
  expect(groupAmount('abc')).toBe('abc')
  expect(parseAmount(groupAmount('125000,50'))).toBe(125000.5)
})
