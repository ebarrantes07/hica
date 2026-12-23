import { deleteClaim, getClaim, listItems, listPages } from './api'
import { savesSettled } from './saveStatus'
import type { Claim, Insurer } from './types'
import { getQueue } from './uploadQueue'

/** Insurer for a new claim: the only one in use, or else the one of the most recently created claim. */
export function defaultInsurer(
  insurers: Pick<Insurer, 'id' | 'archived'>[], claims: Pick<Claim, 'insurer_id' | 'created_at'>[],
): string | null {
  const active = insurers.filter((i) => !i.archived)
  if (active.length === 1) return active[0].id
  const last = claims.filter((c) => active.some((i) => i.id === c.insurer_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return last?.insurer_id ?? null
}

/** Claims created since the app was opened, as they were born. */
const fresh = new Map<string, Claim>()
export const rememberNew = (c: Claim) => { fresh.set(c.id, c) }

const FIELDS = ['title', 'patient_id', 'doctor_id', 'insurer_id', 'service_date', 'status', 'insurer_ref', 'notes', 'paid_amount'] as const
export const isUntouched = (born: Claim, now: Claim) => FIELDS.every((f) => born[f] === now[f]) && Number(now.total_amount) === 0

/**
 * Deletes a claim just created if the person left it without adding anything. Looks at the server
 * first, and keeps the claim whenever there is any doubt. Resolves to whether it was deleted.
 */
export async function dropIfUntouched(id: string): Promise<boolean> {
  const born = fresh.get(id)
  if (!born) return false
  await savesSettled()
  if (getQueue(id).state.pending > 0) return false
  const [now, items, pages] = await Promise.all([getClaim(id), listItems(id), listPages(id)])
  if (!now || !isUntouched(born, now) || items.length || pages.length) return false
  // They may have come back while we were checking.
  if (window.location.hash.includes(id)) return false
  fresh.delete(id)
  await deleteClaim(id)
  return true
}
