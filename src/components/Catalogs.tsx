import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { deleteCatalog, saveCatalog, type CatalogName, type CatalogRow } from '../data/api'
import { keys, useCatalog } from '../data/queries'
import { navigate } from '../hooks'
import { PROVIDER_KIND_LABELS } from '../data/types'
import { fold } from '../lib/format'
import { Dialog } from './Dialog'

interface Field {
  key: string
  label: string
  type?: 'text' | 'date' | 'email' | 'tel'
  required?: boolean
  /** Suggestions (datalist). */
  options?: string[]
  /** Fixed choices (value → label), shown as a select. */
  choices?: Record<string, string>
  /** Initial value for new rows. */
  default?: string
  placeholder?: string
}

const SPECIALTIES = [
  'Medicina general', 'Pediatría', 'Ginecología', 'Cardiología', 'Dermatología', 'Oftalmología',
  'Otorrinolaringología', 'Ortopedia', 'Neurología', 'Gastroenterología', 'Endocrinología', 'Urología',
  'Psicología', 'Psiquiatría', 'Fisioterapia', 'Odontología', 'Nutrición', 'Laboratorio clínico', 'Radiología',
]

const CATALOGS: Record<CatalogName, { title: string; singular: string; fields: Field[] }> = {
  patients: {
    title: 'Pacientes', singular: 'paciente',
    fields: [
      { key: 'name', label: 'Nombre', required: true },
      { key: 'relationship', label: 'Parentesco', options: ['Titular', 'Cónyuge', 'Hijo', 'Hija', 'Padre', 'Madre', 'Otro'] },
    ],
  },
  doctors: {
    title: 'Doctores', singular: 'doctor',
    fields: [
      { key: 'name', label: 'Nombre', required: true, placeholder: 'Dra. María Mora' },
      { key: 'specialty', label: 'Especialidad', options: SPECIALTIES },
      { key: 'medical_code', label: 'Código médico' },
      { key: 'clinic', label: 'Clínica o consultorio' },
    ],
  },
  providers: {
    title: 'Proveedores', singular: 'proveedor',
    fields: [
      { key: 'name', label: 'Nombre', required: true, placeholder: 'Farmacia Fischel, Hospital Clínica Bíblica…' },
      { key: 'kind', label: 'Tipo', choices: PROVIDER_KIND_LABELS, default: 'farmacia' },
      { key: 'tax_id', label: 'Cédula física o jurídica', placeholder: 'Opcional' },
    ],
  },
  insurers: {
    title: 'Aseguradoras', singular: 'aseguradora',
    fields: [
      { key: 'name', label: 'Nombre', required: true },
      { key: 'claims_email', label: 'Correo de reclamos', type: 'email' },
    ],
  },
}

type AnyRow = CatalogRow[CatalogName]
const val = (row: AnyRow | undefined, key: string) => ((row as unknown as Record<string, unknown>)?.[key] as string | null) ?? ''

export function CatalogForm<K extends CatalogName>({ table, initial, initialName, onSaved, onCancel }: {
  table: K
  initial?: CatalogRow[K]
  initialName?: string
  onSaved: (row: CatalogRow[K]) => void
  onCancel: () => void
}) {
  const def = CATALOGS[table]
  const qc = useQueryClient()
  const { data: rows } = useCatalog(table)
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(def.fields.map((f) => [f.key, initial ? val(initial, f.key) : f.key === 'name' ? initialName ?? '' : f.default ?? ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  // Offer specialties already used too.
  const extra = table === 'doctors' ? (rows as CatalogRow['doctors'][] | undefined)?.map((d) => d.specialty).filter(Boolean) as string[] ?? [] : []

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(undefined)
    try {
      const fields = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim() || null]))
      const saved = await saveCatalog(table, { ...(initial ? { id: initial.id } : {}), ...fields } as never)
      await qc.invalidateQueries({ queryKey: keys.catalog(table) })
      await qc.invalidateQueries({ queryKey: keys.claims })
      onSaved(saved as CatalogRow[K])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {def.fields.map((f) => (
        <label key={f.key}>
          {f.label}{f.required && ' *'}
          {f.choices ? (
            <select value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}>
              {Object.entries(f.choices).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          ) : (
            <input type={f.type ?? 'text'} required={f.required} placeholder={f.placeholder} value={values[f.key]}
              list={f.options ? `dl-${table}-${f.key}` : undefined}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
          )}
          {f.options && (
            <datalist id={`dl-${table}-${f.key}`}>
              {[...new Set([...extra, ...f.options])].map((o) => <option key={o} value={o} />)}
            </datalist>
          )}
        </label>
      ))}
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="row end">
        <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  )
}

function describe(table: CatalogName, row: AnyRow): string {
  switch (table) {
    case 'patients': return (row as CatalogRow['patients']).relationship ?? ''
    case 'doctors': { const r = row as CatalogRow['doctors']; return [r.specialty, r.clinic].filter(Boolean).join(' · ') }
    case 'providers': return PROVIDER_KIND_LABELS[(row as CatalogRow['providers']).kind]
    case 'insurers': return (row as CatalogRow['insurers']).claims_email ?? ''
  }
}

export function CatalogScreen({ tab }: { tab: CatalogName }) {
  const def = CATALOGS[tab]
  const qc = useQueryClient()
  const { data: rows, error } = useCatalog(tab)
  const [editing, setEditing] = useState<AnyRow | 'new'>()
  const [text, setText] = useState('')
  const [showArchived, setShowArchived] = useState(false)

  const shown = (rows ?? []).filter((r) => (showArchived || !r.archived) && fold(r.name + ' ' + describe(tab, r)).includes(fold(text)))

  const toggleArchive = async (r: AnyRow) => {
    await saveCatalog(tab, { id: r.id, archived: !r.archived } as never)
    await qc.invalidateQueries({ queryKey: keys.catalog(tab) })
  }
  const remove = async (r: AnyRow) => {
    if (!confirm(`¿Eliminar "${r.name}"? Los reclamos que lo usan quedarán sin ${def.singular}. Si solo quieres ocultarlo, usa Archivar.`)) return
    try {
      await deleteCatalog(tab, r.id)
      await qc.invalidateQueries({ queryKey: keys.catalog(tab) })
      await qc.invalidateQueries({ queryKey: keys.claims })
    } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <>
      <nav className="tabs" aria-label="Catálogos">
        {(Object.keys(CATALOGS) as CatalogName[]).map((t) => (
          <button key={t} className={`tab${t === tab ? ' on' : ''}`} aria-current={t === tab ? 'page' : undefined}
            onClick={() => navigate(`/catalogos/${t}`)}>{CATALOGS[t].title}</button>
        ))}
      </nav>
      <div className="toolbar">
        <input type="search" placeholder={`Buscar ${def.title.toLowerCase()}`} value={text} onChange={(e) => setText(e.target.value)} />
        <label className="check"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Archivados</label>
      </div>
      {error && <p className="alert">{error.message}</p>}
      {rows && rows.length === 0 && <div className="empty"><p>Aún no hay {def.title.toLowerCase()}.</p></div>}
      <ul className="list">
        {shown.map((r) => (
          <li key={r.id} className={`card list-row${r.archived ? ' archived' : ''}`}>
            <button className="list-main" onClick={() => setEditing(r)}>
              <strong>{r.name}{r.archived && <span className="badge">Archivado</span>}</strong>
              <span className="muted">{describe(tab, r) || ' '}</span>
            </button>
            <button className="icon-btn" onClick={() => toggleArchive(r)} aria-label={r.archived ? 'Restaurar' : 'Archivar'}
              title={r.archived ? 'Restaurar' : 'Archivar'}>{r.archived ? '↺' : '🗄'}</button>
            <button className="icon-btn danger" onClick={() => remove(r)} aria-label={`Eliminar ${r.name}`} title="Eliminar">✕</button>
          </li>
        ))}
      </ul>
      <footer className="actionbar">
        <button className="btn primary wide" onClick={() => setEditing('new')}>+ Agregar {def.singular}</button>
      </footer>
      {editing && (
        <Dialog title={editing === 'new' ? `Nuevo ${def.singular}` : `Editar ${def.singular}`} onClose={() => setEditing(undefined)}>
          <CatalogForm table={tab} initial={editing === 'new' ? undefined : editing as never}
            onSaved={() => setEditing(undefined)} onCancel={() => setEditing(undefined)} />
        </Dialog>
      )}
    </>
  )
}

const NEW = '__new__'

function optionHint(table: CatalogName, row: AnyRow): string {
  if (table === 'doctors') { const s = (row as CatalogRow['doctors']).specialty; return s ? ` · ${s}` : '' }
  if (table === 'providers') return ` · ${PROVIDER_KIND_LABELS[(row as CatalogRow['providers']).kind]}`
  return ''
}

/** Select for a catalog with an "add new…" option that opens the form in a dialog. */
export function CatalogSelect({ table, value, onChange, label, initialName }: {
  table: CatalogName
  value: string | null
  onChange: (id: string | null) => void
  label: string
  /** Prefills the name when adding a new entry. */
  initialName?: string
}) {
  const def = CATALOGS[table]
  const { data: rows } = useCatalog(table)
  const [adding, setAdding] = useState(false)
  const options = (rows ?? []).filter((r) => !r.archived || r.id === value)

  return (
    <>
    <label>
      {label}
      <select aria-label={label} value={value ?? ''} onChange={(e) => {
        if (e.target.value === NEW) setAdding(true)
        else onChange(e.target.value || null)
      }}>
        <option value="">— Sin {def.singular} —</option>
        {options.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}{optionHint(table, r)}
          </option>
        ))}
        <option value={NEW}>+ Agregar {def.singular}…</option>
      </select>
    </label>
    {adding && (
      <Dialog title={`Nuevo ${def.singular}`} onClose={() => setAdding(false)}>
        <CatalogForm table={table} initialName={initialName} onSaved={(r) => { setAdding(false); onChange(r.id) }} onCancel={() => setAdding(false)} />
      </Dialog>
    )}
    </>
  )
}
