import { expect, it } from 'vitest'
import { savesSettled, trackSave } from './saveStatus'

it('tells whether it was saved, without rejecting', async () => {
  expect(await trackSave(async () => {})).toBe(true)
  expect(await trackSave(async () => { throw new Error('sin conexión') })).toBe(false)
})

it('waits for the saves in progress', async () => {
  let finish = () => {}
  const order: string[] = []
  const save = trackSave(() => new Promise<void>((r) => { finish = r })).then(() => order.push('guardado'))
  const settled = savesSettled().then(() => order.push('listo'))
  finish()
  await Promise.all([save, settled])
  expect(order).toHaveLength(2)
  await savesSettled()
})
