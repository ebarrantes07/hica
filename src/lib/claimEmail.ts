import type { Claim, ClaimItem, Doctor, Patient, Provider } from '../data/types'
import { ITEM_KIND_LABELS } from '../data/types'
import { formatDate, formatMoneyExact } from './format'

export interface ClaimEmailInput {
  claim: Pick<Claim, 'title' | 'service_date' | 'total_amount' | 'currency' | 'insurer_ref'>
  patient?: Pick<Patient, 'name'>
  doctor?: Pick<Doctor, 'name' | 'specialty'>
  items?: Pick<ClaimItem, 'kind' | 'description' | 'provider_id' | 'invoice_number' | 'amount'>[]
  providers?: Pick<Provider, 'id' | 'name'>[]
  pageCount?: number
}

/** Default subject and text for the email that carries the claim PDF to the insurer. */
export function claimEmail({ claim, patient, doctor, items = [], providers = [], pageCount }: ClaimEmailInput) {
  const date = formatDate(claim.service_date)
  const subject = ['Reclamo de gastos médicos', patient?.name, date].filter(Boolean).join(' – ')
    || claim.title || 'Reclamo de gastos médicos'

  const lines: string[] = ['Buenas,', '', 'Adjunto el reclamo de gastos médicos con la siguiente información:', '']
  if (patient?.name) lines.push(`Paciente: ${patient.name}`)
  if (doctor?.name) lines.push(`Médico: ${doctor.name}${doctor.specialty ? ` (${doctor.specialty})` : ''}`)
  if (date) lines.push(`Fecha de atención: ${date}`)
  if (claim.insurer_ref) lines.push(`Referencia: ${claim.insurer_ref}`)
  lines.push(`Monto total: ${formatMoneyExact(claim.total_amount, claim.currency)}`)

  if (items.length) {
    lines.push('', 'Detalle:')
    for (const i of items) {
      const provider = providers.find((p) => p.id === i.provider_id)?.name
      const extra = [provider, i.invoice_number && `factura ${i.invoice_number}`].filter(Boolean).join(', ')
      const label = i.description?.trim() || ITEM_KIND_LABELS[i.kind]
      lines.push(`- ${label}${extra ? ` (${extra})` : ''}: ${formatMoneyExact(i.amount, claim.currency)}`)
    }
  }
  if (pageCount) lines.push('', `El PDF adjunto tiene ${pageCount} ${pageCount === 1 ? 'página' : 'páginas'}.`)
  lines.push('', 'Quedo atento a la confirmación de recibido y al número de reclamo.', '', 'Saludos cordiales.')
  return { subject, body: lines.join('\n') }
}
