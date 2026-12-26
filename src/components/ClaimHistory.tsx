import { useCallback, useState } from 'react'
import { useExports, useStatusHistory } from '../data/queries'
import { STATUS_LABELS } from '../data/types'
import { PdfViewer } from './PdfViewer'

const CHANNEL_LABELS = { compartir: 'Compartido', descarga: 'Descargado', correo: 'Enviado por correo', drive: 'Subido a Drive', onedrive: 'Subido a OneDrive' }
const when = (iso: string) => new Date(iso).toLocaleString('es-CR', { dateStyle: 'medium', timeStyle: 'short' })

export function ClaimHistory({ claimId }: { claimId: string }) {
  const { data: history } = useStatusHistory(claimId)
  const { data: exports } = useExports(claimId)
  const [viewing, setViewing] = useState<{ path: string; name: string }>()
  const closeViewer = useCallback(() => setViewing(undefined), [])
  const events: { at: string; key: string; text: string; pdf?: { path: string; name: string } }[] = [
    ...(history ?? []).map((h) => ({
      at: h.changed_at, key: `h${h.id}`,
      text: h.old_status ? `Estado: ${STATUS_LABELS[h.old_status]} → ${STATUS_LABELS[h.new_status]}` : `Creado como ${STATUS_LABELS[h.new_status].toLowerCase()}`,
    })),
    ...(exports ?? []).map((e) => ({
      at: e.created_at, key: e.id,
      text: `${CHANNEL_LABELS[e.channel]}${e.channel === 'correo' && e.destination ? ` a ${e.destination}` : ''}: ${e.file_name ?? 'PDF'}${e.page_count ? ` (${e.page_count} págs.)` : ''}`,
      pdf: e.file_path ? { path: e.file_path, name: e.file_name ?? 'PDF' } : undefined,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  if (!events.length) return null
  return (
    <details className="history">
      <summary>Historial ({events.length})</summary>
      <ul>
        {events.map((e) => (
          <li key={e.key}>
            <span className="muted">{when(e.at)}</span> {e.text}
            {e.pdf && <> <button className="link-btn" onClick={() => setViewing(e.pdf)}>Abrir PDF</button></>}
          </li>
        ))}
      </ul>
      {viewing && <PdfViewer {...viewing} onClose={closeViewer} />}
    </details>
  )
}
