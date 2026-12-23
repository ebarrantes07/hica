import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { amountToInput, groupAmount, parseAmount } from '../lib/format'

/** Saves a value; resolves to whether it worked. */
type Commit<T> = (v: T) => Promise<boolean>

/**
 * Text being typed in a field that saves on its own. What was typed stays in the field while it is
 * being saved and when saving fails, so nothing has to be written again.
 */
function useDraft(saved: string) {
  const [text, setText] = useState(saved)
  const [phase, setPhase] = useState<'idle' | 'editing' | 'saving' | 'failed'>('idle')
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- follow the server value when idle
    if (phase === 'idle') setText(saved)
  }, [saved, phase])

  const submit = async (save: () => Promise<boolean>) => {
    setPhase('saving')
    const ok = await save()
    // If they went back to typing meanwhile, leave the field to them.
    setPhase((p) => (p === 'saving' ? (ok ? 'idle' : 'failed') : p))
  }
  return { text, setText, phase, setPhase, submit }
}

function NotSaved({ onRetry }: { onRetry: () => void }) {
  return (
    <span className="error-text not-saved">
      No se guardó. <button type="button" className="link-btn" onClick={onRetry}>Reintentar</button>
    </span>
  )
}

/**
 * Amount input that accepts what people type in Costa Rica ("12 500", "12.500,50") and
 * commits on blur. Shows an error instead of saving garbage.
 */
export function AmountInput({ value, onCommit, label, placeholder = '0', disabled }: {
  value: number | null
  onCommit: Commit<number | null>
  label: string
  placeholder?: string
  disabled?: boolean
}) {
  const { text, setText, phase, setPhase, submit } = useDraft(amountToInput(value))
  const [bad, setBad] = useState(false)

  const commit = () => {
    const v = parseAmount(text)
    if (v !== null && (Number.isNaN(v) || v < 0)) { setBad(true); return }
    setText(amountToInput(v))
    if (v === value) setPhase('idle')
    else void submit(() => onCommit(v))
  }

  return (
    <div className={`field${bad ? ' invalid' : ''}`}>
      <label>
        {label}
        <span className="amount">
          <span aria-hidden>₡</span>
          <input inputMode="decimal" autoComplete="off" value={phase === 'editing' ? text : groupAmount(text)} placeholder={placeholder} disabled={disabled}
            aria-invalid={bad} aria-label={label}
            onFocus={(e) => {
              // Removing the separators drops the selection; select it all so typing replaces the amount.
              flushSync(() => setPhase('editing'))
              e.target.select()
            }}
            onChange={(e) => { setText(e.target.value); setBad(false) }}
            onBlur={commit} />
        </span>
      </label>
      {bad && <small className="error-text">Monto no válido</small>}
      {phase === 'failed' && <NotSaved onRetry={commit} />}
    </div>
  )
}

/** Text input that saves on blur when the value changed. */
export function TextField({ value, onCommit, label, type = 'text', placeholder, multiline }: {
  value: string | null
  onCommit: Commit<string | null>
  label: string
  type?: 'text' | 'date' | 'email'
  placeholder?: string
  multiline?: boolean
}) {
  const { text, setText, phase, setPhase, submit } = useDraft(value ?? '')

  const save = (raw: string) => {
    const v = raw.trim() || null
    if (v === (value ?? null)) setPhase('idle')
    else void submit(() => onCommit(v))
  }
  const common = {
    value: text, placeholder, 'aria-label': label,
    onFocus: () => setPhase('editing'),
    onChange: (e: { target: { value: string } }) => {
      setText(e.target.value)
      // Date inputs commit on change (pickers don't always blur on mobile).
      if (type === 'date') save(e.target.value)
    },
    // A date is already saved, or being saved, by the time it loses focus.
    onBlur: () => { if (type !== 'date' || phase === 'editing') save(text) },
  }
  return (
    <div className={`field${multiline ? ' span-all' : ''}`}>
      <label>
        {label}
        {multiline ? <textarea rows={2} {...common} /> : <input type={type} {...common} />}
      </label>
      {phase === 'failed' && <NotSaved onRetry={() => save(text)} />}
    </div>
  )
}
