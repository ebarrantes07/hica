import { useState, type FormEvent } from 'react'
import type { ClaimPatch } from '../data/api'
import type { Claim } from '../data/types'
import { amountToInput, formatMoney, parseAmount, todayIso } from '../lib/format'
import { statusPatch } from '../lib/tracking'
import { Dialog } from './Dialog'

/** Asks for the amount when a claim is marked as paid: without it the reimbursed percentage is wrong. */
export function PaidDialog({ claim, save, onClose }: {
  claim: Claim; save: (p: ClaimPatch) => Promise<boolean>; onClose: () => void
}) {
  const [text, setText] = useState('')
  const [date, setDate] = useState(claim.paid_at ?? todayIso())
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)

  const submit = async (patch: ClaimPatch) => {
    setBusy(true); setProblem(undefined)
    const ok = await save({ ...statusPatch(claim, 'pagado'), ...patch })
    setBusy(false)
    if (ok) onClose()
    else setProblem('No se guardó. Revisa tu internet e intenta de nuevo.')
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const amount = parseAmount(text)
    if (amount === null || Number.isNaN(amount) || amount < 0) { setProblem('Escribe cuánto te pagaron.'); return }
    void submit({ paid_amount: amount, ...(date && { paid_at: date }) })
  }

  return (
    <Dialog title="¿Cuánto te pagaron?" onClose={busy ? () => {} : onClose}>
      <form className="form" onSubmit={onSubmit}>
        <label>
          Monto pagado
          <span className="amount">
            <span aria-hidden>₡</span>
            <input autoFocus inputMode="decimal" autoComplete="off" value={text} placeholder="0"
              onChange={(e) => { setText(e.target.value); setProblem(undefined) }} />
          </span>
        </label>
        {Number(claim.total_amount) > 0 && (
          <button type="button" className="link-btn" onClick={() => { setText(amountToInput(claim.total_amount)); setProblem(undefined) }}>
            Pagaron todo: {formatMoney(claim.total_amount, claim.currency)}
          </button>
        )}
        <label>
          Fecha de pago
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {problem && <p className="alert" role="alert">{problem}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Marcar como pagado'}</button>
        <button type="button" className="link-btn self-center" disabled={busy} onClick={() => submit({})}>Todavía no sé el monto</button>
      </form>
    </Dialog>
  )
}
