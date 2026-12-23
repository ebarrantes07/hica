import { dismissSaveStatus, useSaveStatus } from '../data/saveStatus'

/** Small notice above the bottom bar, visible wherever the person is on the page. */
export function SaveStatus() {
  const s = useSaveStatus()
  return (
    <div className="save-status" role={s.kind === 'error' ? 'alert' : 'status'}>
      {s.kind === 'saving' && <span>Guardando…</span>}
      {s.kind === 'saved' && <span>✓ Guardado</span>}
      {s.kind === 'error' && (
        <span className="failed">
          <span><strong>No se guardó.</strong> {s.message}</span>
          <button className="icon-btn" onClick={dismissSaveStatus} aria-label="Cerrar aviso">✕</button>
        </span>
      )}
    </div>
  )
}
