import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import * as api from '../data/api'
import { keys, useCatalog } from '../data/queries'
import { CATEGORY_LABELS, ITEM_KIND_LABELS, type Claim, type ClaimItem, type ClaimPage, type ItemKind, type Provider } from '../data/types'
import { amountToInput, formatMoney, parseAmount } from '../lib/format'
import {
  guessProviderKind, invoiceKey, matchProvider, mergeReadings, type InvoiceData, type Reading,
} from '../lib/invoice'
import { InvoiceReader, isXmlFile } from '../lib/invoiceRead'
import { Dialog } from './Dialog'

const NEW = '__nuevo__'

interface Suggestion {
  key: number
  include: boolean
  pageId: string | null
  source: string
  data: InvoiceData
  duplicate: boolean
  kind: ItemKind
  /** Catalog id, NEW for "create it", or '' for none. */
  providerId: string
  newProvider: string
  invoiceNumber: string
  date: string
  amount: string
  description: string
}

const SOURCE_LABEL = { xml: 'XML', pdf: 'PDF', ocr: 'foto' } as const

function toSuggestion(r: Reading, i: number, providers: Provider[], items: ClaimItem[], claim: Claim): Suggestion {
  const d = r.data
  const k = invoiceKey(d)
  const duplicate = !!k && items.some((it) => invoiceKey({ clave: null, invoiceNumber: it.invoice_number }) === k)
  const match = matchProvider(providers, d)
  if (d.currency && d.currency !== claim.currency) d.warnings.push(`La factura está en ${d.currency} y el reclamo en ${claim.currency}.`)
  if (duplicate) d.warnings.unshift('Ya hay una línea con este número de factura.')
  return {
    key: i, pageId: r.pageId, source: r.name, data: d, duplicate,
    include: !duplicate && d.amount !== null,
    kind: d.kind,
    providerId: match?.id ?? (d.provider ? NEW : ''),
    newProvider: d.provider ?? '',
    invoiceNumber: d.invoiceNumber ?? '',
    date: d.date ?? claim.service_date ?? '',
    amount: amountToInput(d.amount),
    description: d.description ?? '',
  }
}

/**
 * Reads the claim's invoices (photos, PDFs, Hacienda XML) on the device and proposes one line per
 * invoice. Nothing is saved until the person reviews the list and taps "Agregar".
 */
export function InvoiceSuggestions({ claim, items, pages, onClose, onSaved }: {
  claim: Claim
  items: ClaimItem[]
  pages: ClaimPage[]
  onClose: () => void
  onSaved: () => void
}) {
  const qc = useQueryClient()
  const { data: providers } = useCatalog('providers')
  // Pages already linked to a line were read before (or typed by hand).
  const unlinked = pages.filter((p) => !p.item_id)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(unlinked.filter((p) => p.category === 'factura').map((p) => p.id)))
  const [xmls, setXmls] = useState<File[]>([])
  const [step, setStep] = useState<'pick' | 'reading' | 'review' | 'saving'>('pick')
  const [progress, setProgress] = useState('')
  const [rows, setRows] = useState<Suggestion[]>([])
  const [error, setError] = useState<string>()
  const xmlInput = useRef<HTMLInputElement>(null)
  const reader = useRef<InvoiceReader | null>(null)

  useEffect(() => () => { void reader.current?.close() }, [])

  const read = async () => {
    setStep('reading')
    setError(undefined)
    const r = (reader.current ??= new InvoiceReader(setProgress))
    const readings: Reading[] = []
    const failed: string[] = []
    const chosen = unlinked.filter((p) => picked.has(p.id))
    let n = 0
    const total = chosen.length + xmls.length
    for (const f of xmls) {
      setProgress(`Leyendo ${++n} de ${total}: ${f.name}`)
      const d = await r.readXml(f).catch(() => null)
      if (d) readings.push({ pageId: null, name: f.name, data: d })
      else failed.push(`${f.name} no es un XML de factura electrónica.`)
    }
    for (const p of chosen) {
      setProgress(`Leyendo ${++n} de ${total}: ${p.name}`)
      try {
        readings.push({ pageId: p.id, name: p.name, data: await r.readPage(p) })
      } catch (e) {
        failed.push(`No se pudo leer ${p.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    void r.close()
    reader.current = null
    const merged = mergeReadings(readings)
    setRows(merged.map((m, i) => toSuggestion(m, i, providers ?? [], items, claim)))
    if (failed.length) setError(failed.join('\n'))
    setStep('review')
  }

  const update = (key: number, patch: Partial<Suggestion>) =>
    setRows((rs) => rs.map((s) => (s.key === key ? { ...s, ...patch } : s)))

  const chosenRows = rows.filter((s) => s.include)
  const badAmount = (s: Suggestion) => { const v = parseAmount(s.amount); return v === null || Number.isNaN(v) || v < 0 }
  const invalid = chosenRows.some(badAmount)
  const sum = chosenRows.reduce((t, s) => t + (badAmount(s) ? 0 : parseAmount(s.amount)!), 0)

  const save = async () => {
    setStep('saving')
    setError(undefined)
    try {
      const created = new Map<string, string>()
      let pos = items.length ? Math.max(...items.map((i) => i.position)) + 1 : 0
      for (const s of chosenRows) {
        let providerId: string | null = s.providerId && s.providerId !== NEW ? s.providerId : null
        const name = s.newProvider.trim()
        if (s.providerId === NEW && name) {
          providerId = created.get(name.toLowerCase()) ?? null
          if (!providerId) {
            const p = await api.saveCatalog('providers', {
              name, kind: guessProviderKind(name, s.kind), tax_id: s.data.providerId,
            })
            created.set(name.toLowerCase(), p.id)
            providerId = p.id
          }
        }
        const item = await api.addItem(claim.id, {
          kind: s.kind,
          provider_id: providerId,
          invoice_number: s.invoiceNumber.trim() || null,
          item_date: s.date || null,
          amount: parseAmount(s.amount)!,
          description: s.description.trim() || null,
          position: pos++,
        })
        // Attach the invoice page to its line so the PDF can group them.
        if (s.pageId) await api.updatePage(s.pageId, { item_id: item.id, category: 'factura' })
        update(s.key, { include: false })
      }
      if (created.size) await qc.invalidateQueries({ queryKey: keys.catalog('providers') })
      await qc.invalidateQueries({ queryKey: keys.items(claim.id) })
      await qc.invalidateQueries({ queryKey: keys.pages(claim.id) })
      onSaved()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      await qc.invalidateQueries({ queryKey: keys.items(claim.id) })
      onSaved()
      setStep('review')
    }
  }

  const busy = step === 'reading' || step === 'saving'

  return (
    <Dialog title="Leer facturas" onClose={busy ? () => {} : onClose}>
      {step === 'pick' && (
        <div className="invoice-pick">
          <p className="muted">
            Se leen en este dispositivo; nada se envía a otro lado. Revisas las líneas antes de guardarlas.
          </p>
          {unlinked.length > 0 ? (
            <ul className="pick-list">
              {unlinked.map((p) => (
                <li key={p.id}>
                  <label className="check">
                    <input type="checkbox" checked={picked.has(p.id)}
                      onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n })} />
                    <span>{p.name} <small className="muted">· {CATEGORY_LABELS[p.category]}{p.kind === 'pdf' ? ' · PDF' : ''}</small></span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No hay páginas sin línea. Adjunta las facturas con 📷 o 📁, o elige el XML.</p>
          )}
          {xmls.length > 0 && <p className="muted">XML: {xmls.map((f) => f.name).join(', ')}</p>}
          <div className="row">
            <button className="btn" onClick={() => xmlInput.current?.click()}>+ XML de factura electrónica</button>
            <button className="btn primary" disabled={!picked.size && !xmls.length} onClick={read}>
              Leer {picked.size + xmls.length || ''}
            </button>
          </div>
          <input ref={xmlInput} type="file" hidden multiple accept=".xml,application/xml,text/xml"
            onChange={(e) => { const fs = [...(e.target.files ?? [])].filter(isXmlFile); setXmls((x) => [...x, ...fs]); e.target.value = '' }} />
        </div>
      )}

      {step === 'reading' && (
        <div className="center invoice-reading" aria-live="polite">
          <div className="spinner dark" />
          <p>{progress || 'Leyendo…'}</p>
        </div>
      )}

      {(step === 'review' || step === 'saving') && (
        <div className="invoice-review">
          {rows.length === 0 && <p className="muted">No encontré datos de factura en lo elegido.</p>}
          {rows.map((s) => (
            <fieldset key={s.key} className={`card item-row suggestion${s.include ? '' : ' off'}`} disabled={step === 'saving'}>
              <label className="check span-all">
                <input type="checkbox" checked={s.include} onChange={(e) => update(s.key, { include: e.target.checked })} />
                <span><strong>{s.source}</strong> <small className="muted">· leído de {SOURCE_LABEL[s.data.source]}</small></span>
              </label>
              {s.data.warnings.length > 0 && (
                <ul className="warn span-all">{s.data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
              )}
              <label>
                Tipo
                <select value={s.kind} onChange={(e) => update(s.key, { kind: e.target.value as ItemKind })}>
                  {Object.entries(ITEM_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>
                Proveedor
                <select value={s.providerId} onChange={(e) => update(s.key, { providerId: e.target.value })}>
                  <option value="">— Sin proveedor —</option>
                  {(providers ?? []).filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value={NEW}>+ Nuevo{s.newProvider ? `: ${s.newProvider}` : '…'}</option>
                </select>
              </label>
              {s.providerId === NEW && (
                <label>
                  Nombre del proveedor nuevo
                  <input value={s.newProvider} onChange={(e) => update(s.key, { newProvider: e.target.value })} />
                </label>
              )}
              <label>
                N.º de factura
                <input value={s.invoiceNumber} onChange={(e) => update(s.key, { invoiceNumber: e.target.value })} />
              </label>
              <label>
                Fecha
                <input type="date" value={s.date} onChange={(e) => update(s.key, { date: e.target.value })} />
              </label>
              <label className={s.include && badAmount(s) ? 'invalid' : undefined}>
                Monto
                <span className="amount">
                  <span aria-hidden>₡</span>
                  <input inputMode="decimal" value={s.amount} placeholder="0" aria-invalid={s.include && badAmount(s)}
                    onChange={(e) => update(s.key, { amount: e.target.value })} />
                </span>
              </label>
              <label>
                Descripción
                <input value={s.description} placeholder="Qué se pagó" onChange={(e) => update(s.key, { description: e.target.value })} />
              </label>
            </fieldset>
          ))}
          {error && <p className="alert" role="alert" style={{ whiteSpace: 'pre-line' }}>{error}</p>}
          <div className="row">
            <button className="btn" onClick={() => { setRows([]); setError(undefined); setStep('pick') }} disabled={busy}>Volver</button>
            <button className="btn primary wide" onClick={save} disabled={busy || !chosenRows.length || invalid}>
              {step === 'saving' ? 'Guardando…' : `Agregar ${chosenRows.length} ${chosenRows.length === 1 ? 'línea' : 'líneas'} · ${formatMoney(sum, claim.currency)}`}
            </button>
          </div>
          {invalid && <small className="error-text">Revisa los montos marcados.</small>}
        </div>
      )}
    </Dialog>
  )
}
