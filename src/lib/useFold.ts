import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * A summary that opens into its fields. The fields stay mounted while hidden, so what was typed is
 * never lost: closing waits for an invalid value to be corrected, and a failed save opens them again.
 */
export function useFold(initiallyOpen: boolean, focusOnMount = false) {
  const [open, setOpen] = useState(initiallyOpen)
  const fields = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(focusOnMount)

  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    const target = open ? fields.current?.querySelector<HTMLElement>('select, input') : toggle.current
    target?.focus()
  }, [open])

  const show = useCallback(() => { moveFocus.current = true; setOpen(true) }, [])
  const close = useCallback(() => {
    // Not every phone takes the focus out of the field when a button is tapped, and leaving it is what saves.
    const active = document.activeElement
    if (active instanceof HTMLElement && fields.current?.contains(active)) active.blur()
    setTimeout(() => {
      const invalid = fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      if (invalid) { invalid.focus(); return }
      moveFocus.current = true
      setOpen(false)
    }, 0)
  }, [])
  /** Shows the fields again when their save fails, where the typed value and "Reintentar" are. */
  const reopenOnFailure = useCallback(async (saving: Promise<boolean>) => {
    const ok = await saving
    if (!ok) setOpen(true)
    return ok
  }, [])

  return { open, fields, toggle, show, close, reopenOnFailure }
}
