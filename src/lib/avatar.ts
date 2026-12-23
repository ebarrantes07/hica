import type { Patient } from '../data/types'

/** Backgrounds that keep white initials readable. */
export const AVATAR_COLORS = ['#0f766e', '#1d4ed8', '#b45309', '#7e22ce', '#be185d', '#4d7c0f', '#475569', '#9f1239']

/** "María Fernanda Rodríguez" → "MF", "Ana" → "A". First names tell a family apart better than surnames. */
export function initials(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0].toLocaleUpperCase('es')).join('')
}

/**
 * A color per patient, given out in the order they were created: adding or renaming patients
 * doesn't change the others, and the first eight never share one.
 */
export function avatarColors(patients: Pick<Patient, 'id' | 'created_at'>[]): Map<string, string> {
  const order = [...patients].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  return new Map(order.map((p, i) => [p.id, AVATAR_COLORS[i % AVATAR_COLORS.length]]))
}
