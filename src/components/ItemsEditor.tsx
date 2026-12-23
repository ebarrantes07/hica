import { useState } from 'react'
import * as api from '../data/api'
import { useQueryClient } from '@tanstack/react-query'
import { keys, useCatalog } from '../data/queries'
import { trackSave } from '../data/saveStatus'
import { ITEM_KIND_LABELS, type Claim, type ClaimItem, type ClaimPage, type ItemKind } from '../data/types'
import { formatDayMonth, formatMoney } from '../lib/format'
import { useFold } from '../lib/useFold'
import { CatalogSelect } from './Catalogs'
import { AmountInput, TextField } from './fields'
import { InvoiceSuggestions } from './InvoiceSuggestions'

/** One invoice: a line to read, that opens into its fields. */
function ItemLine({ item, currency, provider, isNew, run }: {
  item: ClaimItem; currency: Claim['currency']; provider?: string; isNew: boolean; run: (fn: () => Promise<unknown>) => Promise<boolean>
}) {
  const { open, fields, toggle, show, close, reopenOnFailure } = useFold(isNew, isNew)
  const save = (patch: Parameters<typeof api.updateItem>[1]) => reopenOnFailure(run(() => api.updateItem(item.id, patch)))
  const detail = [item.description, provider, formatDayMonth(item.item_date)].filter(Boolean).join(' · ')

  return (
    <li>
      <button ref={toggle} className="item-line" hidden={open} aria-expanded={open} onClick={show}>
        <span className="claim-main">
          <span>{ITEM_KIND_LABELS[item.kind]}</span>
          {detail && <span className="muted">{detail}</span>}
        </span>
        <strong>{formatMoney(item.amount, currency)}</strong>
        <span className="muted" aria-hidden>›</span>
      </button>
      <div ref={fields} className="item-fields" hidden={!open}>
        <label>
          Tipo
          <select aria-label="Tipo" value={item.kind} onChange={(e) => save({ kind: e.target.value as ItemKind })}>
            {Object.entries(ITEM_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <AmountInput label="Monto" value={Number(item.amount)} onCommit={(v) => save({ amount: v ?? 0 })} />
        <div className="span-all">
          <CatalogSelect table="providers" label="Proveedor" value={item.provider_id} onChange={(id) => save({ provider_id: id })} />
        </div>
        <div className="span-all">
          <TextField label="Descripción" value={item.description} placeholder="Qué se pagó" onCommit={(v) => save({ description: v })} />
        </div>
        <TextField label="Fecha" type="date" value={item.item_date} onCommit={(v) => save({ item_date: v })} />
        <TextField label="N.º de factura" value={item.invoice_number} onCommit={(v) => save({ invoice_number: v })} />
        <div className="item-end span-all">
          <button className="link-btn danger" onClick={() => { if (confirm('¿Quitar esta línea?')) void run(() => api.deleteItem(item.id)) }}>Quitar línea</button>
          <button className="btn" onClick={close}>Cerrar</button>
        </div>
      </div>
    </li>
  )
}

export function ItemsEditor({ claim, items, pages, onChanged }: { claim: Claim; items: ClaimItem[]; pages: ClaimPage[]; onChanged: () => void }) {
  const qc = useQueryClient()
  const { data: providers } = useCatalog('providers')
  const [reading, setReading] = useState(false)
  const [added, setAdded] = useState<string>()

  const run = async (fn: () => Promise<unknown>) => {
    const ok = await trackSave(fn)
    await qc.invalidateQueries({ queryKey: keys.items(claim.id) })
    onChanged()
    return ok
  }

  const add = () => run(async () => {
    const item = await api.addItem(claim.id, {
      kind: items.length === 0 ? 'consulta' : 'medicamento',
      amount: 0,
      item_date: claim.service_date,
      position: items.length ? Math.max(...items.map((i) => i.position)) + 1 : 0,
    })
    setAdded(item.id)
  })

  return (
    <section className="items">
      {items.length === 0
        ? <p className="muted">Agrega una línea por factura, o usa «Leer facturas» para sacarlas de las fotos, PDF o XML.</p>
        : (
          <div className="card">
            <ul className="item-lines">
              {items.map((it) => (
                <ItemLine key={it.id} item={it} currency={claim.currency} isNew={it.id === added} run={run}
                  provider={providers?.find((p) => p.id === it.provider_id)?.name} />
              ))}
            </ul>
            <p className="items-total">
              <span>Total</span><span>{formatMoney(items.reduce((s, i) => s + Number(i.amount), 0), claim.currency)}</span>
            </p>
          </div>
        )}
      <div className="row even">
        <button className="btn" onClick={() => setReading(true)}>Leer facturas</button>
        <button className="btn" onClick={add} aria-label="Agregar línea">+ Línea</button>
      </div>
      {reading && (
        <InvoiceSuggestions claim={claim} items={items} pages={pages}
          onClose={() => setReading(false)} onSaved={onChanged} />
      )}
    </section>
  )
}
