/**
 * Reads Costa Rican invoices (Hacienda "comprobantes electrónicos") into suggested claim lines.
 * Everything here is pure string work so it runs anywhere (and in tests); getting the text out of
 * a PDF or a photo lives in invoiceRead.ts.
 */
import type { Currency, ItemKind, Provider, ProviderKind } from '../data/types'
import { fold, parseAmount } from './format'

export type InvoiceSource = 'xml' | 'pdf' | 'ocr'

export interface InvoiceData {
  source: InvoiceSource
  /** 50-digit Hacienda key, when found. */
  clave: string | null
  /** 20-digit consecutive number printed as the invoice number (or whatever number we found). */
  invoiceNumber: string | null
  /** YYYY-MM-DD */
  date: string | null
  provider: string | null
  /** Issuer id (cédula física/jurídica) without leading zeros. */
  providerId: string | null
  amount: number | null
  currency: Currency | null
  kind: ItemKind
  description: string | null
  /** Things the person should double-check, in plain Spanish. */
  warnings: string[]
}

// ---------------------------------------------------------------------------
// Clave and consecutivo
// ---------------------------------------------------------------------------

export const DOC_TYPES: Record<string, string> = {
  '01': 'Factura electrónica',
  '02': 'Nota de débito',
  '03': 'Nota de crédito',
  '04': 'Tiquete electrónico',
  '08': 'Factura de compra',
  '09': 'Factura de exportación',
  '10': 'Recibo electrónico de pago',
}

export interface ClaveParts {
  date: string
  issuerId: string
  consecutivo: string
  docType: string
}

const validDate = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** True for a 20-digit consecutivo: sucursal(3) terminal(5) tipo(2) número(10). */
export function isConsecutivo(s: string): boolean {
  return /^\d{20}$/.test(s) && s.slice(8, 10) in DOC_TYPES && !/^0+$/.test(s.slice(10))
}

/** Splits a Hacienda clave: 506 + ddmmyy + cédula(12) + consecutivo(20) + situación(1) + seguridad(8). */
export function parseClave(clave: string): ClaveParts | null {
  if (!/^506\d{47}$/.test(clave)) return null
  const d = Number(clave.slice(3, 5)), m = Number(clave.slice(5, 7)), y = 2000 + Number(clave.slice(7, 9))
  if (!validDate(y, m, d)) return null
  const consecutivo = clave.slice(21, 41)
  if (!isConsecutivo(consecutivo)) return null
  if (!'123'.includes(clave[41])) return null
  return {
    date: iso(y, m, d),
    issuerId: clave.slice(9, 21).replace(/^0+/, ''),
    consecutivo,
    docType: consecutivo.slice(8, 10),
  }
}

// ---------------------------------------------------------------------------
// Kind
// ---------------------------------------------------------------------------

const KIND_WORDS: [ItemKind, RegExp][] = [
  ['examen', /laborator|examen|analisis clinic|hemograma|rayos x|radiolog|ultrason|ecograf|tomograf|resonancia|mamograf|imagenes medicas|patolog|biopsia|electrocardio/],
  ['medicamento', /farmac|botica|medicament|tableta|capsula|jarabe|\bmg\b|suspension oral|crema topica/],
  ['consulta', /consulta|honorario|consultorio|cita medica|valoracion/],
]

/** Guesses the line type from the provider name and invoice text. */
export function guessKind(...texts: (string | null | undefined)[]): ItemKind {
  const t = fold(texts.filter(Boolean).join(' '))
  for (const [kind, re] of KIND_WORDS) if (re.test(t)) return kind
  return 'otro'
}

// ---------------------------------------------------------------------------
// XML (the file Hacienda requires the issuer to send with every electronic invoice)
// ---------------------------------------------------------------------------

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&')
  .trim()

/** Inner text of every <Tag> (any namespace prefix), in order. */
function tags(xml: string, name: string): string[] {
  const re = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, 'g')
  return [...xml.matchAll(re)].map((m) => m[1])
}
const tag = (xml: string, name: string): string | null => {
  const v = tags(xml, name)[0]
  return v === undefined ? null : decode(v) || null
}

const tidyName = (s: string | null) => s?.replace(/\s+/g, ' ').trim() || null

/**
 * Reads a Hacienda XML: FacturaElectronica, TiqueteElectronico, notes (v4.3/v4.4), or the
 * MensajeHacienda acceptance file. Returns null when the file is something else.
 */
export function parseHaciendaXml(xml: string): InvoiceData | null {
  const root = /<(?:[\w.-]+:)?(FacturaElectronica|TiqueteElectronico|NotaCreditoElectronica|NotaDebitoElectronica|FacturaElectronicaCompra|ReciboElectronicoPago|MensajeHacienda)[\s>]/.exec(xml)?.[1]
  if (!root) return null
  const warnings: string[] = []
  const clave = tag(xml, 'Clave')?.replace(/\D/g, '') || null
  const parts = clave ? parseClave(clave) : null

  if (root === 'MensajeHacienda') {
    const amount = parseNumber(tag(xml, 'MontoTotalFactura'))
    const provider = tidyName(tag(xml, 'NombreEmisor'))
    warnings.push('Es la respuesta de Hacienda, no la factura: no trae el detalle.')
    return {
      source: 'xml', clave, invoiceNumber: parts?.consecutivo ?? null, date: parts?.date ?? null,
      provider, providerId: tag(xml, 'NumeroCedulaEmisor')?.replace(/^0+/, '') ?? parts?.issuerId ?? null,
      amount, currency: null, kind: guessKind(provider), description: null, warnings,
    }
  }

  const emisor = tags(xml, 'Emisor')[0] ?? ''
  const provider = tidyName(tag(emisor, 'NombreComercial')) ?? tidyName(tag(emisor, 'Nombre'))
  const providerId = tag(tag(emisor, 'Identificacion') ?? '', 'Numero')?.replace(/^0+/, '') ?? parts?.issuerId ?? null
  const fecha = tag(xml, 'FechaEmision')
  const date = fecha && /^\d{4}-\d{2}-\d{2}/.test(fecha) ? fecha.slice(0, 10) : parts?.date ?? null
  const resumen = tags(xml, 'ResumenFactura')[0] ?? xml
  const amount = parseNumber(tag(resumen, 'TotalComprobante'))
  const code = tag(resumen, 'CodigoMoneda')
  const currency: Currency | null = code === 'USD' ? 'USD' : code === 'CRC' || !code ? 'CRC' : null
  if (code && !currency) warnings.push(`La factura está en ${code}.`)

  const lines = tags(xml, 'LineaDetalle').map((l) => tidyName(tag(l, 'Detalle'))).filter((d): d is string => !!d)
  const description = lines.length
    ? truncate(lines.slice(0, 3).join(', ') + (lines.length > 3 ? ` y ${lines.length - 3} más` : ''), 120)
    : null

  if (root === 'NotaCreditoElectronica') warnings.push('Es una nota de crédito: resta, no suma.')
  if (root === 'NotaDebitoElectronica') warnings.push('Es una nota de débito.')

  return {
    source: 'xml', clave,
    invoiceNumber: tag(xml, 'NumeroConsecutivo')?.replace(/\D/g, '') || parts?.consecutivo || null,
    date, provider, providerId, amount, currency,
    kind: guessKind(provider, lines.join(' ')), description, warnings,
  }
}

const parseNumber = (s: string | null): number | null => {
  if (!s) return null
  const n = Number(s.trim())
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// ---------------------------------------------------------------------------
// Free text (PDF text layer or OCR of a photo)
// ---------------------------------------------------------------------------

/** Finds 50-digit claves even when OCR splits them with spaces or dashes. */
export function findClave(text: string): string | null {
  for (const m of text.matchAll(/\d(?:[ \t\-.]?\d){49,}/g)) {
    const digits = m[0].replace(/\D/g, '')
    for (let i = digits.indexOf('506'); i >= 0 && i + 50 <= digits.length; i = digits.indexOf('506', i + 1)) {
      const c = digits.slice(i, i + 50)
      if (parseClave(c)) return c
    }
  }
  return null
}

function findConsecutivo(text: string): string | null {
  for (const m of text.matchAll(/\d(?:[ \t-]?\d){19}/g)) {
    const d = m[0].replace(/\D/g, '')
    if (isConsecutivo(d)) return d
  }
  return null
}

/** Invoice number when there is no electronic consecutive: "Factura N.º 12345", "No. 0012-334". */
function findLooseNumber(text: string): string | null {
  const m = /(?:factura|fact\.|tiquete|recibo|comprobante)\s*(?:electr[oó]nica\s*)?(?:n[°º.o]*\s*|num(?:ero)?\.?\s*|#\s*)?[:.]?\s*([A-Z]{0,3}-?\d[\w-]{1,24})/i.exec(text)
  return m && /\d/.test(m[1]) ? m[1] : null
}

const AMOUNT = /(?:₡|¢|CRC|USD|\$)?\s*(\d{1,3}(?:[.,  ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)/g

/** Amounts that appear on a line (ignores percentages and short integers that look like quantities). */
function amountsIn(line: string): number[] {
  const out: number[] = []
  for (const m of line.matchAll(AMOUNT)) {
    const after = line.slice((m.index ?? 0) + m[0].length).trimStart()
    if (after.startsWith('%')) continue
    const v = parseAmount(m[1])
    if (v !== null && !Number.isNaN(v) && v > 0) out.push(v)
  }
  return out
}

const TOTAL_SKIP = /sub\s*-?\s*total|descuento|impuesto|\biva\b|gravad|exent|exoner|servicios|mercanc|otros cargos|vuelto|cambio|efectivo|tarjeta|recibido|devoluc|lineas|articulos|unidades|cantidad/
const TOTAL_GOOD: [RegExp, number][] = [
  [/total\s*(?:del\s*)?comprobante/, 5],
  [/total\s*a\s*pagar|monto\s*a\s*pagar|total\s*(?:de\s*la\s*)?factura|importe\s*total|monto\s*total/, 4],
  [/total\s*neto|gran\s*total|total\s*general/, 3],
  [/\btotal\b/, 2],
]

/** Picks the invoice total from lines that mention "total". */
export function findTotal(text: string): number | null {
  const lines = text.split(/\r?\n/)
  let best: { score: number; value: number; pos: number } | null = null
  lines.forEach((raw, i) => {
    const line = fold(raw)
    if (!/total|a pagar/.test(line) || TOTAL_SKIP.test(line)) return
    const score = TOTAL_GOOD.find(([re]) => re.test(line))?.[1] ?? 1
    // The amount is usually on the same line, sometimes on the next one.
    let vals = amountsIn(raw.replace(/^[^\d₡¢$]*total[^\d₡¢$]*/i, ''))
    if (!vals.length && lines[i + 1]) vals = amountsIn(lines[i + 1])
    if (!vals.length) return
    const value = vals[vals.length - 1]
    // Prefer the strongest label; for ties the later line (totals sit at the bottom).
    if (!best || score > best.score || (score === best.score && i >= best.pos)) best = { score, value, pos: i }
  })
  return (best as { value: number } | null)?.value ?? null
}

/** dd/mm/yyyy, dd-mm-yy, yyyy-mm-dd or "5 de marzo de 2026". Prefers dates on a line that says "fecha". */
export function findDate(text: string): string | null {
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic']
  const candidates: { date: string; score: number }[] = []
  text.split(/\r?\n/).forEach((raw) => {
    const line = fold(raw)
    const bonus = /fecha|emision|emitid/.test(line) ? 2 : 0
    const push = (y: number, m: number, d: number) => {
      if (y < 100) y += 2000
      if (y >= 2000 && y <= 2100 && validDate(y, m, d)) candidates.push({ date: iso(y, m, d), score: bonus })
    }
    for (const m of line.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) push(+m[1], +m[2], +m[3])
    for (const m of line.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/g)) push(+m[3], +m[2], +m[1])
    for (const m of line.matchAll(/\b(\d{1,2})\s*(?:de\s*)?([a-z]{3})[a-z]*\.?\s*(?:de\s*|del\s*)?(\d{4})\b/g)) {
      const mi = months.indexOf(m[2] === 'sep' ? 'set' : m[2])
      if (mi >= 0) push(+m[3], mi + 1, +m[1])
    }
  })
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.date ?? null
}

const COMPANY = /\b(s\.?\s?a\.?|s\.?\s?r\.?\s?l\.?|ltda|limitada|sociedad anonima)\s*$|farmac|botica|laborator|clinica|hospital|consultorio|centro medico|policlinic|diagnostic/

/** Best guess at the issuer's name: a company-looking line near the top, else the first wordy line. */
export function findProvider(text: string): string | null {
  // "CLINICA SAN JOSE - FACTURA 00123": keep the part that is not the document title.
  const lines = text.split(/\r?\n/).slice(0, 15)
    .flatMap((l) => l.split(/\s+[-–|]\s+/))
    .map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const wordy = (l: string) => /[a-záéíóúñ]{3}/i.test(l) && (l.match(/\d/g)?.length ?? 0) < l.length / 3 &&
    l.length >= 4 && l.length <= 60 && !/[₡¢$]|\.{3}|\d[.,]\d{2}\b/.test(l)
  const skip = /factura|tiquete|comprobante|cedula|tel[eé]fono|correo|e-?mail|www\.|direcci|clave|consecutivo|fecha|cliente|receptor|pagina/
  const named = /^(?:emisor|raz[oó]n social|nombre comercial)\s*:?\s*(.+)$/i
  for (const l of lines) { const m = named.exec(l); if (m && wordy(m[1])) return m[1] }
  const company = lines.find((l) => wordy(l) && !skip.test(fold(l)) && COMPANY.test(fold(l)))
  return company ?? lines.find((l) => wordy(l) && !skip.test(fold(l))) ?? null
}

/** Reads what it can from the text of a PDF or a photo. */
export function parseInvoiceText(text: string, source: Exclude<InvoiceSource, 'xml'>): InvoiceData {
  const warnings: string[] = []
  const clave = findClave(text)
  const parts = clave ? parseClave(clave) : null
  const consecutivo = parts?.consecutivo ?? findConsecutivo(text)
  const provider = findProvider(text)
  const amount = findTotal(text)
  const date = findDate(text) ?? parts?.date ?? null
  const usd = /\bUSD\b|d[oó]lares|\$/i.test(text) && !/\bCRC\b|colones|₡/i.test(text)
  if (consecutivo && consecutivo.slice(8, 10) === '03') warnings.push('Parece una nota de crédito: resta, no suma.')
  if (amount === null) warnings.push('No encontré el total.')
  if (source === 'ocr') warnings.push('Leído de una foto: revisa monto y número.')
  return {
    source, clave,
    invoiceNumber: consecutivo ?? findLooseNumber(text),
    date, provider,
    providerId: parts?.issuerId ?? null,
    amount,
    currency: usd ? 'USD' : 'CRC',
    kind: guessKind(provider, text),
    description: null,
    warnings,
  }
}

/** Key used to tell whether two readings are the same invoice. */
export function invoiceKey(d: Pick<InvoiceData, 'invoiceNumber' | 'clave'>): string | null {
  const c = d.clave ? parseClave(d.clave)?.consecutivo : null
  return c ?? d.invoiceNumber?.replace(/\D/g, '') ?? null
}

export interface Reading {
  /** Claim page the data came from (null for an XML picked only to read it). */
  pageId: string | null
  name: string
  data: InvoiceData
}

/**
 * Joins readings of the same invoice (e.g. the XML and the photo of the printed copy):
 * XML fields win, the page link is kept so the photo ends up attached to the line.
 */
export function mergeReadings(readings: Reading[]): Reading[] {
  const out: Reading[] = []
  for (const r of readings) {
    const k = invoiceKey(r.data)
    const same = k ? out.find((o) => invoiceKey(o.data) === k) : undefined
    if (!same) { out.push({ ...r, data: { ...r.data, warnings: [...r.data.warnings] } }); continue }
    const [best, other] = r.data.source === 'xml' && same.data.source !== 'xml' ? [r, same] : [same, r]
    const data: InvoiceData = { ...other.data }
    for (const [key, v] of Object.entries(best.data) as [keyof InvoiceData, unknown][]) {
      if (v !== null && key !== 'warnings') (data as unknown as Record<string, unknown>)[key] = v
    }
    data.warnings = best.data.source === 'xml' ? [...best.data.warnings] : [...new Set([...best.data.warnings, ...other.data.warnings])]
    Object.assign(same, {
      pageId: same.pageId ?? r.pageId,
      name: same.pageId ? same.name : r.pageId ? r.name : same.name,
      data,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Provider catalog
// ---------------------------------------------------------------------------

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').replace(/^0+/, '')
const nameKey = (s: string | null | undefined) =>
  fold(s).replace(/\b(s\.?\s?a|s\.?\s?r\.?\s?l|ltda|limitada|sociedad anonima|de|del|la|el)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()

/** Finds the catalog provider for an invoice: same cédula first, then same name. */
export function matchProvider(providers: Provider[], d: Pick<InvoiceData, 'provider' | 'providerId'>): Provider | null {
  const active = providers.filter((p) => !p.archived)
  const id = digits(d.providerId)
  if (id) {
    const byId = active.find((p) => digits(p.tax_id) === id)
    if (byId) return byId
  }
  const n = nameKey(d.provider)
  if (n.length < 3) return null
  return active.find((p) => nameKey(p.name) === n)
    ?? active.find((p) => { const k = nameKey(p.name); return k.length >= 5 && (n.includes(k) || k.includes(n)) })
    ?? null
}

/** Provider type for a new catalog entry. */
export function guessProviderKind(name: string | null, itemKind: ItemKind): ProviderKind {
  const t = fold(name)
  if (/farmac|botica/.test(t)) return 'farmacia'
  if (/laborator/.test(t)) return 'laboratorio'
  if (/hospital/.test(t)) return 'hospital'
  if (/clinica|centro medico|policlinic/.test(t)) return 'clinica'
  if (/consultorio|\bdra?\.? /.test(t)) return 'consultorio'
  return ({ medicamento: 'farmacia', examen: 'laboratorio', consulta: 'consultorio', otro: 'otro' } as const)[itemKind]
}
