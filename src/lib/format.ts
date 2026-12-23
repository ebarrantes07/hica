import type { Currency } from '../data/types'

const money = new Map<string, Intl.NumberFormat>()

function moneyFormat(currency: Currency, decimals: number): Intl.NumberFormat {
  const k = `${currency}:${decimals}`
  let f = money.get(k)
  if (!f) {
    f = new Intl.NumberFormat('es-CR', { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    money.set(k, f)
  }
  return f
}

/** "₡1 234 567,50" (es-CR), for what must match the invoices. Whole amounts drop the decimals. */
export function formatMoneyExact(amount: number | null | undefined, currency: Currency = 'CRC'): string {
  const v = Number(amount ?? 0)
  return moneyFormat(currency, Number.isInteger(v) ? 0 : 2).format(v)
}

/** Amount to read on screen: colones are rounded to whole ones; the stored amount keeps its cents. */
export function formatMoney(amount: number | null | undefined, currency: Currency = 'CRC'): string {
  return currency === 'CRC' ? moneyFormat(currency, 0).format(Number(amount ?? 0)) : formatMoneyExact(amount, currency)
}

/** Text for an amount input, without currency sign or thousands separators: "1234567,50". */
export function amountToInput(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return ''
  const v = Number(amount)
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ',')
}

/** Adds thousands separators to a typed amount ("125000,50" → "125 000,50"); anything else is left as is. */
export function groupAmount(text: string): string {
  const v = parseAmount(text)
  if (v === null || Number.isNaN(v)) return text
  const [whole, cents] = amountToInput(v).split(',')
  return whole.replace(/\B(?=(\d{3})+$)/g, '\u00a0') + (cents ? `,${cents}` : '')
}

/**
 * Parses what people type in Costa Rica: "12 500", "12.500", "12,500.75", "12.500,75", "₡12500".
 * Returns null for empty input and NaN for garbage.
 */
export function parseAmount(text: string): number | null {
  let s = text.replace(/[₡$\s  ]|CRC|USD/gi, '')
  if (!s) return null
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // Both separators: the last one is the decimal separator.
    const dec = lastComma > lastDot ? ',' : '.'
    const thou = dec === ',' ? '.' : ','
    s = s.split(thou).join('').replace(dec, '.')
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.'
    const parts = s.split(sep)
    // One separator followed by exactly 3 digits, used more than once or with a long head, is a thousands separator.
    const looksThousands = parts.length > 2 || (parts[parts.length - 1].length === 3 && sep === '.')
    s = looksThousands ? parts.join('') : parts.join('.')
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN
  return Math.round(Number(s) * 100) / 100
}

const dateFmt = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short', year: 'numeric' })

/** "5 mar 2026" from "2026-03-05". */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d)
}

const dayFmt = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' })

/** "5 mar" from "2026-03-05". */
export function formatDayMonth(iso: string | null | undefined): string {
  return iso ? dayFmt.format(new Date(`${iso}T00:00:00`)) : ''
}

/** Today as YYYY-MM-DD in the device's time zone. */
export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Whole days between two YYYY-MM-DD dates, independent of the device's time zone. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000)

/** Paid ÷ claimed, 0..1, or null when it can't be computed. */
export function reimbursedRatio(paid: number | null | undefined, total: number | null | undefined): number | null {
  if (paid === null || paid === undefined || !total) return null
  return Number(paid) / Number(total)
}

export function formatPercent(ratio: number | null): string {
  if (ratio === null) return '—'
  return new Intl.NumberFormat('es-CR', { style: 'percent', maximumFractionDigits: 1 }).format(ratio)
}

/** ASCII file name piece: "José Pérez" → "Jose_Perez". */
export function slug(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '')
}

/** Lower-case, accent-free text for searching. */
export function fold(text: string | null | undefined): string {
  return (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
