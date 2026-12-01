import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteClaim, newId, type Claim } from '../db'
import { navigate } from '../hooks'

async function createClaim() {
  const now = Date.now()
  const claim: Claim = {
    id: newId(),
    title: `Reclamo ${new Date(now).toLocaleDateString('es-CR')}`,
    status: 'borrador',
    pageOrder: [],
    createdAt: now,
    updatedAt: now,
  }
  await db.claims.add(claim)
  navigate(`/reclamo/${claim.id}`)
}

export function ClaimList() {
  const claims = useLiveQuery(() => db.claims.orderBy('updatedAt').reverse().toArray(), [])

  return (
    <div className="screen">
      <header className="topbar">
        <img src="/favicon.svg" alt="" className="logo" />
        <h1>Mis reclamos</h1>
      </header>

      <main className="content">
        {claims && claims.length === 0 && (
          <div className="empty">
            <p>Aún no hay reclamos.</p>
            <p className="muted">Crea uno y agrega el formulario, las facturas y los resultados para armar el PDF.</p>
          </div>
        )}
        <ul className="claim-list">
          {claims?.map((c) => (
            <li key={c.id} className="card claim-row">
              <a href={`#/reclamo/${c.id}`} className="claim-link">
                <strong>{c.title}</strong>
                <span className="muted">
                  {c.patientName ? `${c.patientName} · ` : ''}
                  {c.pageOrder.length} {c.pageOrder.length === 1 ? 'documento' : 'documentos'} ·{' '}
                  {new Date(c.updatedAt).toLocaleDateString('es-CR')}
                </span>
              </a>
              <button
                className="icon-btn danger"
                aria-label={`Eliminar ${c.title}`}
                onClick={() => { if (confirm(`¿Eliminar "${c.title}" y todas sus páginas?`)) deleteClaim(c.id) }}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      </main>

      <footer className="actionbar">
        <button className="btn primary wide" onClick={createClaim}>+ Nuevo reclamo</button>
      </footer>
    </div>
  )
}
