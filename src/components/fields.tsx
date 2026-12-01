import { useEffect, useState } from 'react'
import { amountToInput, parseAmount } from '../lib/format'

/**
 * Amount input that accepts what people type in Costa Rica ("12 500", "12.500,50") and
 * commits on blur. Shows an error instead of saving garbage.
 */
export function AmountInput({ value, onCommit, label, placeholder = '0', disabled }: {
  value: number | null
  onCommit: (v: number | null) => void
  label: string
  placeholder?: string
  disabled?: boolean
}) {
  const [text, setText] = useState(amountToInput(value))
  const [bad, setBad] = useState(false)
  // Follow outside changes while the field is not being edited.
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- sync from server value when idle
    if (!focused) setText(amountToInput(value))
  }, [value, focused])

  return (
    <label className={bad ? 'invalid' : undefined}>
      {label}
      <span className="amount">
        <span aria-hidden>₡</span>
        <input inputMode="decimal" autoComplete="off" value={text} placeholder={placeholder} disabled={disabled}
          aria-invalid={bad} aria-label={label}
          onFocus={() => setFocused(true)}
          onChange={(e) => { setText(e.target.value); setBad(false) }}
          onBlur={() => {
            setFocused(false)
            const v = parseAmount(text)
            if (v !== null && (Number.isNaN(v) || v < 0)) { setBad(true); return }
            if (v !== value) onCommit(v)
            setText(amountToInput(v))
          }} />
      </span>
      {bad && <small className="error-text">Monto no válido</small>}
    </label>
  )
}

/** Text input that saves on blur when the value changed. */
export function TextField({ value, onCommit, label, type = 'text', placeholder, multiline }: {
  value: string | null
  onCommit: (v: string | null) => void
  label: string
  type?: 'text' | 'date' | 'email'
  placeholder?: string
  multiline?: boolean
}) {
  const [text, setText] = useState(value ?? '')
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- sync from server value when idle
    if (!focused) setText(value ?? '')
  }, [value, focused])

  const commit = () => {
    setFocused(false)
    const v = text.trim() || null
    if (v !== (value ?? null)) onCommit(v)
  }
  const common = {
    value: text, placeholder, 'aria-label': label,
    onFocus: () => setFocused(true),
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: commit,
  }
  return (
    <label className={multiline ? 'span-all' : undefined}>
      {label}
      {multiline ? <textarea rows={2} {...common} /> : (
        // Date inputs commit on change (pickers don't always blur on mobile).
        <input type={type} {...common}
          onChange={type === 'date'
            ? (e) => { setText(e.target.value); if ((e.target.value || null) !== (value ?? null)) onCommit(e.target.value || null) }
            : common.onChange} />
      )}
    </label>
  )
}
