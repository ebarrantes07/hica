import { useRef, useState } from 'react'
import type { ClaimPage, PageCategory } from '../data/types'
import type { useUploadQueue } from '../data/uploadQueue'
import { addImagePage, removePage } from '../lib/pages'

export interface Shot {
  key: string
  /** Set once the photo is processed and saved. */
  page?: ClaimPage
}

/**
 * Photos taken since the camera was opened, so they can be reviewed or discarded together.
 * Everything goes through the claim's upload queue, one task at a time and in order.
 */
export function useCameraSession(claimId: string, queue: ReturnType<typeof useUploadQueue>, onChanged: () => void) {
  const [open, setOpen] = useState(false)
  const [shots, setShots] = useState<Shot[]>([])
  const session = useRef({ discarded: false, pages: [] as ClaimPage[] })

  const start = () => {
    session.current = { discarded: false, pages: [] }
    setShots([])
    setOpen(true)
  }

  /** Returns right away so the next sheet can be shot. */
  const shoot = (blob: Blob, category: PageCategory) => {
    const s = session.current
    const key = crypto.randomUUID()
    setShots((all) => [...all, { key }])
    queue.add(async () => {
      if (s.discarded) return
      try {
        const page = await addImagePage(claimId, {
          blob, name: `Foto ${new Date().toLocaleTimeString('es-CR')}`, source: 'camara', detect: true, category,
        })
        s.pages.push(page)
        setShots((all) => all.map((x) => (x.key === key ? { key, page } : x)))
      } catch (e) {
        setShots((all) => all.filter((x) => x.key !== key))
        throw e
      }
    }, onChanged)
  }

  const removeShot = (page: ClaimPage) => {
    const s = session.current
    s.pages = s.pages.filter((p) => p.id !== page.id)
    setShots((all) => all.filter((x) => x.page?.id !== page.id))
    queue.add(() => removePage(page), onChanged)
  }

  /** Drops the photos of this session: the ones waiting are skipped and the saved ones are deleted. */
  const discard = () => {
    const s = session.current
    s.discarded = true
    setOpen(false)
    queue.add(async () => { for (const p of s.pages) await removePage(p) }, onChanged)
  }

  return { open, shots, start, finish: () => setOpen(false), shoot, removeShot, discard }
}
