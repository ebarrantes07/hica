import type { Adjustments } from '../lib/filters'
import type { Quad } from '../lib/geometry'

export type ClaimStatus = 'borrador' | 'presentado' | 'en_tramite' | 'pagado' | 'rechazado'
export type ItemKind = 'consulta' | 'medicamento' | 'examen' | 'otro'
export type PageCategory = 'formulario' | 'factura' | 'resultado' | 'receta' | 'otro'
export type PageKind = 'image' | 'pdf'
export type PageSource = 'camara' | 'archivo'
export type ExportChannel = 'compartir' | 'descarga' | 'correo' | 'drive' | 'onedrive'
export type Currency = 'CRC' | 'USD'
export type ProviderKind = 'farmacia' | 'hospital' | 'clinica' | 'laboratorio' | 'consultorio' | 'otro'

export const STATUS_LABELS: Record<ClaimStatus, string> = {
  borrador: 'Borrador',
  presentado: 'Presentado',
  en_tramite: 'En trámite',
  pagado: 'Pagado',
  rechazado: 'Rechazado',
}
export const STATUSES = Object.keys(STATUS_LABELS) as ClaimStatus[]

export const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  consulta: 'Consulta',
  medicamento: 'Medicamentos',
  examen: 'Exámenes',
  otro: 'Otro',
}

export const PROVIDER_KIND_LABELS: Record<ProviderKind, string> = {
  farmacia: 'Farmacia',
  hospital: 'Hospital',
  clinica: 'Clínica',
  laboratorio: 'Laboratorio',
  consultorio: 'Consultorio',
  otro: 'Otro',
}

export const CATEGORY_LABELS: Record<PageCategory, string> = {
  formulario: 'Formulario de reclamo',
  factura: 'Factura',
  resultado: 'Resultado de examen',
  receta: 'Receta',
  otro: 'Otro',
}

export interface PageEdit extends Adjustments {
  /** Crop corners normalised to 0..1 of the original image (TL, TR, BR, BL). */
  quad: Quad
  /** Clockwise rotation applied after cropping. */
  rotation: 0 | 90 | 180 | 270
}

interface Owned {
  id: string
  owner_id: string
  created_at: string
}

export interface Patient extends Owned {
  name: string
  relationship: string | null
  archived: boolean
}

export interface Doctor extends Owned {
  name: string
  specialty: string | null
  medical_code: string | null
  clinic: string | null
  archived: boolean
}

export interface Insurer extends Owned {
  name: string
  claims_email: string | null
  /** Gets a copy (CC) of the claims sent to claims_email. */
  cc_email: string | null
  archived: boolean
}

export interface Provider extends Owned {
  name: string
  kind: ProviderKind
  archived: boolean
}

export interface Claim extends Owned {
  title: string
  patient_id: string | null
  doctor_id: string | null
  insurer_id: string | null
  /** YYYY-MM-DD */
  service_date: string | null
  currency: Currency
  /** Postgres numeric comes back as a number through PostgREST. */
  total_amount: number
  insurer_ref: string | null
  status: ClaimStatus
  submitted_at: string | null
  paid_amount: number | null
  paid_at: string | null
  rejection_reason: string | null
  notes: string | null
  updated_at: string
}

/** Row of the claims_overview view: the claim plus catalog names and counts. */
export interface ClaimOverview extends Claim {
  patient_name: string | null
  doctor_name: string | null
  doctor_specialty: string | null
  insurer_name: string | null
  page_count: number
  cover_thumb_path: string | null
}

export interface ClaimItem extends Owned {
  claim_id: string
  kind: ItemKind
  description: string | null
  provider_id: string | null
  invoice_number: string | null
  item_date: string | null
  amount: number
  position: number
}

export interface ClaimPage extends Owned {
  claim_id: string
  item_id: string | null
  kind: PageKind
  category: PageCategory
  source: PageSource
  name: string
  position: number
  original_path: string
  processed_path: string | null
  thumb_path: string | null
  edit: PageEdit | null
  pdf_page_count: number | null
}

export interface ClaimExport extends Owned {
  claim_id: string
  channel: ExportChannel
  destination: string | null
  file_path: string | null
  file_name: string | null
  file_size: number | null
  sha256: string | null
  page_count: number | null
}

export interface StatusChange {
  id: number
  claim_id: string
  old_status: ClaimStatus | null
  new_status: ClaimStatus
  changed_at: string
  note: string | null
}
