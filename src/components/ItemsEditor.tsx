import { useState } from 'react'
import * as api from '../data/api'
import { useQueryClient } from '@tanstack/react-query'
import { keys } from '../data/queries'
import { ITEM_KIND_LABELS, type Claim, type ClaimItem, type ClaimPage, type ItemKind } from '../data/types'
import { CatalogSelect } from './Catalogs'
import { AmountInput, TextField } from './fields'
import { InvoiceSuggestions } from './InvoiceSuggestions'

export function ItemsEditor({ claim, items, pages, onChanged }: { claim: Claim; items: ClaimItem[]; pages: ClaimPage[]; onChanged: () => void }) {
  const qc = useQueryClient()
  const [error, setError] = useState<string>()
  const [reading, setReading] = useState(false)

  const run = async (fn: () => Promise<unknown>) => {
    setError(undefined)
    try { await fn() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    await qc.invalidateQueries({ queryKey: keys.items(claim.id) })
    onChanged()
  }

  const add = () => run(() => api.addItem(claim.id, {
    kind: items.length === 0 ? 'consulta' : 'medicamento',
    amount: 0,
    item_date: claim.service_date,
    position: items.length ? Math.max(...items.map((i) => i.position)) + 1 : 0,
  }))

  return (
    <section className="items">
      {items.length === 0 && <p className="muted">Agrega una línea por factura, o usa «Leer facturas» para sacarlas de las fotos, PDF o XML.</p>}
      {items.map((it) => (
        <div key={it.id} className="card item-row">
          <label>
            Tipo
            <select aria-label="Tipo" value={it.kind} onChange={(e) => run(() => api.updateItem(it.id, { kind: e.target.value as ItemKind }))}>
              {Object.entries(ITEM_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <TextField label="Descripción" value={it.description} placeholder="Qué se pagó"
            onCommit={(v) => run(() => api.updateItem(it.id, { description: v }))} />
          <CatalogSelect table="providers" label="Proveedor" value={it.provider_id}
            onChange={(id) => run(() => api.updateItem(it.id, { provider_id: id }))} />
          <TextField label="N.º de factura" value={it.invoice_number}
            onCommit={(v) => run(() => api.updateItem(it.id, { invoice_number: v }))} />
          <TextField label="Fecha" type="date" value={it.item_date}
            onCommit={(v) => run(() => api.updateItem(it.id, { item_date: v }))} />
          <AmountInput label="Monto" value={Number(it.amount)}
            onCommit={(v) => run(() => api.updateItem(it.id, { amount: v ?? 0 }))} />
          <button className="icon-btn danger item-del" aria-label="Quitar línea" title="Quitar línea"
            onClick={() => { if (confirm('¿Quitar esta línea?')) run(() => api.deleteItem(it.id)) }}>✕</button>
        </div>
      ))}
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="row">
        <button className="btn" onClick={add}>+ Agregar línea</button>
        <button className="btn" onClick={() => setReading(true)}>🧾 Leer facturas</button>
      </div>
      {reading && (
        <InvoiceSuggestions claim={claim} items={items} pages={pages}
          onClose={() => setReading(false)} onSaved={onChanged} />
      )}
    </section>
  )
}
