import type { ClaimPatch } from '../data/api'
import type { Claim, Doctor, Insurer, Patient } from '../data/types'
import { avatarColors, initials } from '../lib/avatar'
import { formatDate } from '../lib/format'
import { useFold } from '../lib/useFold'
import { CatalogSelect } from './Catalogs'
import { TextField } from './fields'

/** Who, with whom and when: a summary that opens into the fields. Claims still missing that start open. */
export function ClaimData({ claim, patients, patient, doctor, insurer, save: saveClaim }: {
  claim: Claim
  patients: Patient[]
  patient?: Patient
  doctor?: Doctor
  insurer?: Insurer
  save: (p: ClaimPatch) => Promise<boolean>
}) {
  const { open, fields, toggle, show, close, reopenOnFailure } = useFold(
    !claim.patient_id || (claim.status === 'borrador' && !claim.doctor_id))
  const save = (p: ClaimPatch) => reopenOnFailure(saveClaim(p))

  return (
    <section className="card" aria-label="Datos de la atención">
      <div className="claim-summary" hidden={open}>
        <div className={`avatar${patient ? '' : ' none'}`} aria-hidden
          style={{ background: patient && avatarColors(patients).get(patient.id) }}>{initials(patient?.name) || '?'}</div>
        <div className="claim-main">
          <strong>{patient?.name ?? 'Sin paciente'}</strong>
          {doctor && <span className="claim-detail">{[doctor.name, doctor.specialty].filter(Boolean).join(' · ')}</span>}
          <span className="muted">{[formatDate(claim.service_date), insurer?.name].filter(Boolean).join(' · ')}</span>
          {claim.notes && <span className="muted one-line">Notas: {claim.notes}</span>}
        </div>
        <button ref={toggle} className="link-btn" onClick={show} aria-expanded={open} aria-label="Editar datos de la atención">Editar</button>
      </div>
      <div ref={fields} className="meta" hidden={!open}>
        <CatalogSelect table="patients" label="Paciente" value={claim.patient_id} onChange={(v) => save({ patient_id: v })} />
        <CatalogSelect table="doctors" label="Doctor" value={claim.doctor_id} onChange={(v) => save({ doctor_id: v })} />
        <TextField label="Fecha de atención" type="date" value={claim.service_date} onCommit={(v) => save({ service_date: v })} />
        <CatalogSelect table="insurers" label="Aseguradora" value={claim.insurer_id} onChange={(v) => save({ insurer_id: v })} />
        <TextField label="Nombre del reclamo (opcional)" value={claim.title || null} onCommit={(v) => save({ title: v ?? '' })} />
        <TextField label="Notas" multiline value={claim.notes} onCommit={(v) => save({ notes: v })} />
        <div className="row end span-all"><button className="btn" onClick={close}>Listo</button></div>
      </div>
    </section>
  )
}
