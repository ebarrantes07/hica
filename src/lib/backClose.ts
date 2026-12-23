import { useEffect, useRef } from 'react'

/**
 * Makes the phone's back button close what is open on top (viewer, camera, dialog) instead of
 * leaving the claim. While anything is open there is one extra history entry; going back uses it up.
 */
const GUARD = 'hicaOverlay'
const stack: (() => void)[] = []
let guarded = false
/** We called history.back() ourselves and its popstate has not arrived yet. */
let undoing = false
let timer: ReturnType<typeof setTimeout> | undefined

function sync() {
  if (undoing) return
  if (stack.length && !guarded) {
    history.pushState({ [GUARD]: true }, '')
    guarded = true
  } else if (!stack.length && guarded) {
    guarded = false
    // After navigating somewhere else our entry is no longer the current one: leave it alone.
    if (history.state?.[GUARD]) { undoing = true; history.back() }
  }
}

/** Deferred so that one overlay replacing another (viewer → editor) keeps the same entry. */
const scheduleSync = () => { clearTimeout(timer); timer = setTimeout(sync, 0) }

function onPopState() {
  if (undoing) undoing = false
  else if (guarded) {
    guarded = false
    stack[stack.length - 1]?.()
  }
  // If it stayed open (busy, or the person chose not to discard), protect it again.
  scheduleSync()
}

export function useBackClose(onClose: () => void) {
  const latest = useRef(onClose)
  useEffect(() => { latest.current = onClose })
  useEffect(() => {
    const close = () => latest.current()
    if (!stack.length) window.addEventListener('popstate', onPopState)
    stack.push(close)
    scheduleSync()
    return () => {
      stack.splice(stack.indexOf(close), 1)
      scheduleSync()
    }
  }, [])
}
