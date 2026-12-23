import { useSyncExternalStore } from 'react'

/** What the person sees about saving: shared by every field of the claim. */
export type SaveState = { kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; message: string }

let state: SaveState = { kind: 'idle' }
let running = 0
let hide: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const idle: (() => void)[] = []

function set(next: SaveState) {
  clearTimeout(hide)
  state = next
  if (next.kind === 'saved') hide = setTimeout(() => set({ kind: 'idle' }), 2000)
  listeners.forEach((l) => l())
}

/** Runs a save and shows how it went. Resolves to whether it was saved; never rejects. */
export async function trackSave(save: () => Promise<unknown>): Promise<boolean> {
  running++
  set({ kind: 'saving' })
  let failure: string | undefined
  try {
    await save()
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e)
  }
  running--
  if (failure !== undefined) set({ kind: 'error', message: failure })
  // An error from another field stays until something is saved after it.
  else if (running === 0 && state.kind !== 'error') set({ kind: 'saved' })
  if (running === 0) idle.splice(0).forEach((f) => f())
  return failure === undefined
}

/** Resolves once no save is in progress. */
export const savesSettled = () => (running === 0 ? Promise.resolve() : new Promise<void>((r) => { idle.push(r) }))

export const dismissSaveStatus = () => set({ kind: 'idle' })

export function useSaveStatus(): SaveState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => state)
}
