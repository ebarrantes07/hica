import type { ReactNode } from 'react'
import { useBlob } from '../data/queries'
import type { ClaimPage } from '../data/types'
import { useObjectUrl } from '../hooks'
import { slug } from '../lib/format'
import { pdfSourcePath } from '../lib/pages'
import { ViewerShell } from './ViewerShell'

/** Shows a photo as it goes into the PDF (already cropped and adjusted). */
export function ImageViewer({ page, title, action, footer, onClose }: {
  page: ClaimPage; title: string; action?: ReactNode; footer?: ReactNode; onClose: () => void
}) {
  const path = pdfSourcePath(page)
  const { data: blob, error } = useBlob(path)
  const url = useObjectUrl(blob)
  const ext = /\.\w+$/.exec(path)?.[0] ?? '.jpg'
  return (
    <ViewerShell name={title} blob={blob} fileName={`${slug(page.name.replace(/\.\w+$/, '')) || 'documento'}${ext}`}
      error={error?.message} ready={!!url} onClose={onClose}
      action={action} footer={footer}>
      {(width) => <img className="viewer-image" src={url} alt={title} style={{ width }} />}
    </ViewerShell>
  )
}
