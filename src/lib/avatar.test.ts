import { expect, it } from 'vitest'
import { AVATAR_COLORS, avatarColors, initials } from './avatar'

it('takes the initials of the first two words', () => {
  expect(['María Fernanda Rodríguez Jiménez', ' ana ', 'Óscar Mora', '', null].map(initials)).toEqual(['MF', 'A', 'ÓM', '', ''])
})

it('gives colors by creation order, whatever the order of the list', () => {
  const p = [{ id: 'b', created_at: '2026-02-01' }, { id: 'a', created_at: '2026-01-01' }]
  const colors = avatarColors(p)
  expect([colors.get('a'), colors.get('b')]).toEqual(AVATAR_COLORS.slice(0, 2))
  expect(avatarColors([{ id: 'c', created_at: '2026-03-01' }, ...p]).get('b')).toBe(colors.get('b'))
})
