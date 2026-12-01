/**
 * Integration tests against a running Supabase (local: `npx supabase start`).
 * Run with: npm run test:db  (needs SUPABASE_TEST_URL, SUPABASE_TEST_ANON_KEY and SUPABASE_TEST_SERVICE_KEY).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const url = process.env.SUPABASE_TEST_URL
const anon = process.env.SUPABASE_TEST_ANON_KEY
const service = process.env.SUPABASE_TEST_SERVICE_KEY

describe.skipIf(!url || !anon || !service)('Supabase schema (fase 1)', () => {
  const admin = () => createClient(url!, service!, { auth: { persistSession: false } })
  const users: { id: string; client: SupabaseClient }[] = []
  const stamp = Date.now()

  async function makeUser(n: number) {
    const email = `test${n}-${stamp}@example.com`
    const password = 'test-password-123'
    const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    const client = createClient(url!, anon!, { auth: { persistSession: false } })
    const s = await client.auth.signInWithPassword({ email, password })
    if (s.error) throw s.error
    return { id: data.user.id, client }
  }

  beforeAll(async () => {
    users.push(await makeUser(1), await makeUser(2))
  })
  afterAll(async () => {
    for (const u of users) await admin().auth.admin.deleteUser(u.id)
  })

  it('lets a user build a claim with catalogs, items, total and status history', async () => {
    const db = users[0].client
    const patient = (await db.from('patients').insert({ name: 'Ana Pérez', relationship: 'Titular' }).select().single()).data!
    const doctor = (await db.from('doctors').insert({ name: 'Dra. Mora', specialty: 'Cardiología' }).select().single()).data!
    const claim = (await db.from('claims').insert({ patient_id: patient.id, doctor_id: doctor.id, service_date: '2026-03-05' }).select().single())
    expect(claim.error).toBeNull()
    const id = claim.data!.id
    expect(claim.data!.owner_id).toBe(users[0].id)
    expect(claim.data!.currency).toBe('CRC')

    await db.from('claim_items').insert([
      { claim_id: id, kind: 'consulta', amount: 45000 },
      { claim_id: id, kind: 'medicamento', amount: 12500.5 },
    ])
    let c = (await db.from('claims').select('*').eq('id', id).single()).data!
    expect(Number(c.total_amount)).toBe(57500.5)

    const item = (await db.from('claim_items').select('id').eq('claim_id', id).eq('kind', 'medicamento').single()).data!
    await db.from('claim_items').update({ amount: 10000 }).eq('id', item.id)
    await db.from('claim_items').delete().eq('kind', 'consulta').eq('claim_id', id)
    c = (await db.from('claims').select('*').eq('id', id).single()).data!
    expect(Number(c.total_amount)).toBe(10000)

    // Status flow fills dates and history.
    await db.from('claims').update({ status: 'presentado' }).eq('id', id)
    await db.from('claims').update({ status: 'pagado', paid_amount: 8000 }).eq('id', id)
    c = (await db.from('claims').select('*').eq('id', id).single()).data!
    expect(c.submitted_at).not.toBeNull()
    expect(c.paid_at).not.toBeNull()
    const hist = (await db.from('claim_status_history').select('old_status,new_status').eq('claim_id', id).order('id')).data!
    expect(hist).toEqual([
      { old_status: null, new_status: 'borrador' },
      { old_status: 'borrador', new_status: 'presentado' },
      { old_status: 'presentado', new_status: 'pagado' },
    ])
    // Users can't forge history rows.
    const forged = await db.from('claim_status_history').insert({ owner_id: users[0].id, claim_id: id, new_status: 'rechazado' })
    expect(forged.error).not.toBeNull()

    const view = (await db.from('claims_overview').select('*').eq('id', id).single()).data!
    expect(view.patient_name).toBe('Ana Pérez')
    expect(view.doctor_specialty).toBe('Cardiología')
    expect(view.page_count).toBe(0)
  })

  it('links line items to providers of the same user only', async () => {
    const [a, b] = users
    const prov = (await a.client.from('providers').insert({ name: 'Farmacia Fischel', kind: 'farmacia', tax_id: '3101012345' }).select().single()).data!
    expect(prov.kind).toBe('farmacia')
    const claimA = (await a.client.from('claims').insert({ title: 'con proveedor' }).select().single()).data!
    const item = await a.client.from('claim_items').insert({ claim_id: claimA.id, amount: 5000, provider_id: prov.id }).select().single()
    expect(item.error).toBeNull()

    expect((await b.client.from('providers').select('*').eq('id', prov.id)).data).toEqual([])
    const claimB = (await b.client.from('claims').insert({ title: 'ajeno' }).select().single()).data!
    expect((await b.client.from('claim_items').insert({ claim_id: claimB.id, amount: 1, provider_id: prov.id })).error).not.toBeNull()

    // Deleting the provider keeps the line, without provider.
    await a.client.from('providers').delete().eq('id', prov.id)
    expect((await a.client.from('claim_items').select('provider_id').eq('id', item.data!.id).single()).data!.provider_id).toBeNull()
  })

  it('keeps each user in their own rows and files', async () => {
    const [a, b] = users
    const claimA = (await a.client.from('claims').insert({ title: 'privado' }).select().single()).data!
    const patientA = (await a.client.from('patients').insert({ name: 'Solo A' }).select().single()).data!

    expect((await b.client.from('claims').select('*').eq('id', claimA.id)).data).toEqual([])
    expect((await b.client.from('claims_overview').select('*').eq('id', claimA.id)).data).toEqual([])
    expect((await b.client.from('patients').select('*').eq('id', patientA.id)).data).toEqual([])
    const upd = await b.client.from('claims').update({ title: 'hackeado' }).eq('id', claimA.id).select()
    expect(upd.data).toEqual([])
    // Can't hang rows on someone else's claim or use their catalogs.
    expect((await b.client.from('claim_items').insert({ claim_id: claimA.id, amount: 1 })).error).not.toBeNull()
    expect((await b.client.from('claims').insert({ patient_id: patientA.id })).error).not.toBeNull()
    // Can't claim to be someone else.
    expect((await b.client.from('claims').insert({ owner_id: a.id })).error).not.toBeNull()

    // Storage: own folder only.
    const blob = new Blob(['%PDF-1.4 test'], { type: 'application/pdf' })
    const pathA = `${a.id}/${claimA.id}/p1/documento.pdf`
    expect((await a.client.storage.from('claims').upload(pathA, blob)).error).toBeNull()
    expect((await b.client.storage.from('claims').download(pathA)).error).not.toBeNull()
    expect((await b.client.storage.from('claims').upload(`${a.id}/x/intruso.pdf`, blob)).error).not.toBeNull()
    expect((await a.client.storage.from('claims').download(pathA)).data).toBeTruthy()

    // Anonymous visitors see nothing.
    const anonClient = createClient(url!, anon!, { auth: { persistSession: false } })
    expect((await anonClient.from('claims').select('*')).data ?? []).toEqual([])
    expect((await anonClient.storage.from('claims').download(pathA)).error).not.toBeNull()

    // Deleting the claim cascades to its rows.
    await a.client.from('claim_pages').insert({ claim_id: claimA.id, kind: 'pdf', original_path: pathA, pdf_page_count: 1 })
    await a.client.from('claims').delete().eq('id', claimA.id)
    expect((await a.client.from('claim_pages').select('*').eq('claim_id', claimA.id)).data).toEqual([])
  })
})
