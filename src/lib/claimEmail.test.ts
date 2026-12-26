import { describe, expect, it } from 'vitest'
import { claimEmail } from './claimEmail'
import { buildMime, encodeHeader, isEmail, mailtoUrl, parseAddresses } from './gmail'

const nbsp = (s: string) => s.replace(/\s/g, ' ')

describe('claimEmail', () => {
  it('lists the claim data and the detail lines', () => {
    const { subject, body } = claimEmail({
      claim: { title: '', service_date: '2026-03-05', total_amount: 45000, currency: 'CRC', insurer_ref: null },
      patient: { name: 'José Pérez' },
      doctor: { name: 'Dra. Mora', specialty: 'Pediatría' },
      providers: [{ id: 'p1', name: 'Farmacia Fischel' }],
      items: [
        { kind: 'consulta', description: null, provider_id: null, invoice_number: null, amount: 30000 },
        { kind: 'medicamento', description: '', provider_id: 'p1', invoice_number: '123', amount: 15000 },
      ],
      pageCount: 3,
    })
    expect(subject).toBe('Reclamo de gastos médicos – José Pérez – 5 mar 2026')
    expect(nbsp(body)).toContain('Médico: Dra. Mora (Pediatría)')
    expect(nbsp(body)).toContain('Monto total: ₡45 000')
    expect(nbsp(body)).toContain('- Consulta: ₡30 000')
    expect(nbsp(body)).toContain('- Medicamentos (Farmacia Fischel, factura 123): ₡15 000')
    expect(body).toContain('3 páginas')
  })
})

describe('gmail mime', () => {
  it('encodes non-ASCII headers only', () => {
    expect(encodeHeader('Hola')).toBe('Hola')
    expect(encodeHeader('Reclamo – José')).toMatch(/^=\?UTF-8\?B\?.+\?=$/)
  })

  it('builds a message with the PDF attached', () => {
    const mime = buildMime({
      to: ['reclamos@aseguradora.cr'],
      subject: 'Reclamo – José',
      body: 'Línea 1\nLínea 2',
      attachment: { name: 'a.pdf', type: 'application/pdf', bytes: new TextEncoder().encode('%PDF-1.7') },
    }, 'B')
    expect(mime).toContain('To: reclamos@aseguradora.cr\r\n')
    expect(mime).toContain('Content-Type: multipart/mixed; boundary="B"')
    expect(mime).toContain('Content-Disposition: attachment; filename="a.pdf"')
    expect(mime).toContain(btoa('%PDF-1.7'))
    expect(mime.trimEnd().endsWith('--B--')).toBe(true)
    const text = mime.split('--B')[1].split('\r\n\r\n')[1].replace(/\r\n/g, '')
    expect(new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)))).toBe('Línea 1\r\nLínea 2')
  })

  it('sends a copy only when there is one', () => {
    const msg = { to: ['reclamos@aseguradora.cr'], subject: 'S', body: 'B' }
    expect(buildMime({ ...msg, cc: ['yo@x.com', 'b@y.cr'] })).toContain('\r\nCc: yo@x.com, b@y.cr\r\n')
    expect(buildMime({ ...msg, cc: [] })).not.toContain('Cc:')
    expect(mailtoUrl({ ...msg, cc: ['yo+1@x.com'] })).toBe('mailto:reclamos@aseguradora.cr?cc=yo%2B1@x.com&subject=S&body=B')
    expect(mailtoUrl(msg)).toBe('mailto:reclamos@aseguradora.cr?subject=S&body=B')
  })

  it('parses and checks addresses', () => {
    expect(parseAddresses('a@x.com, b@y.cr; c@z.org')).toEqual(['a@x.com', 'b@y.cr', 'c@z.org'])
    expect(isEmail('reclamos@ins.cr')).toBe(true)
    expect(isEmail('reclamos@ins')).toBe(false)
  })
})
