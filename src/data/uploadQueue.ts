import { useSyncExternalStore } from 'react'

/**
 * Sequential background queue for page uploads, so the camera can keep shooting while
 * earlier photos are processed and uploaded. One queue per claim.
 */
interface State { pending: number; errors: string[] }

type Listener = () => void

class Queue {
  state: State = { pending: 0, errors: [] }
  private chain: Promise<void> = Promise.resolve()
  private listeners = new Set<Listener>()

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  subscribe = (l: Listener) => {
    this.listeners.add(l)
    return () => { this.listeners.delete(l) }
  }

  add(task: () => Promise<unknown>, onDone?: () => void) {
    this.set({ pending: this.state.pending + 1 })
    this.chain = this.chain.then(async () => {
      try {
        await task()
      } catch (e) {
        this.set({ errors: [...this.state.errors, e instanceof Error ? e.message : String(e)] })
      } finally {
        this.set({ pending: this.state.pending - 1 })
        onDone?.()
      }
    })
    return this.chain
  }

  clearErrors() { this.set({ errors: [] }) }
}

const queues = new Map<string, Queue>()

export function getQueue(claimId: string): Queue {
  let q = queues.get(claimId)
  if (!q) { q = new Queue(); queues.set(claimId, q) }
  return q
}

export function useUploadQueue(claimId: string) {
  const q = getQueue(claimId)
  const state = useSyncExternalStore(q.subscribe, () => q.state)
  return { ...state, add: q.add.bind(q), clearErrors: q.clearErrors.bind(q) }
}

/** True while any claim still has uploads in flight (used to warn before closing the tab). */
export const anyPending = () => [...queues.values()].some((q) => q.state.pending > 0)
