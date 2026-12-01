import { describe, expect, it } from 'vitest'
import type { Provider } from '../data/types'
import {
  findClave, findDate, findProvider, findTotal, guessKind, guessProviderKind, invoiceKey, matchProvider, mergeReadings, parseClave, parseHaciendaXml,
  parseInvoiceText,
} from './invoice'

// 506 | 050326 | 003101123456 | 00100001 01 0000004512 | 1 | 87654321
const CLAVE = '50605032600310112345600100001010000004512187654321'

const XML = `<?xml version="1.0" encoding="utf-8"?>
<FacturaElectronica xmlns="https://cdn.comprobanteselectronicos.go.cr/xml-schemas/v4.4/facturaElectronica">
  <Clave>${CLAVE}</Clave>
  <ProveedorSistemas>3101999999</ProveedorSistemas>
  <NumeroConsecutivo>00100001010000004512</NumeroConsecutivo>
  <FechaEmision>2026-03-05T10:22:31-06:00</FechaEmision>
  <Emisor>
    <Nombre>FARMACIAS SALUD TOTAL SOCIEDAD ANONIMA</Nombre>
    <Identificacion><Tipo>02</Tipo><Numero>3101123456</Numero></Identificacion>
    <NombreComercial>Farmacia Salud &amp; Vida</NombreComercial>
  </Emisor>
  <Receptor><Nombre>EMMANUEL PRUEBA</Nombre></Receptor>
  <DetalleServicio>
    <LineaDetalle><NumeroLinea>1</NumeroLinea><Detalle>Amoxicilina 500 mg</Detalle><MontoTotal>8000.00000</MontoTotal></LineaDetalle>
    <LineaDetalle><NumeroLinea>2</NumeroLinea><Detalle>Ibuprofeno 400 mg</Detalle><MontoTotal>4500.00000</MontoTotal></LineaDetalle>
  </DetalleServicio>
  <ResumenFactura>
    <CodigoTipoMoneda><CodigoMoneda>CRC</CodigoMoneda><TipoCambio>1</TipoCambio></CodigoTipoMoneda>
    <TotalVenta>12500.00000</TotalVenta>
    <TotalImpuesto>250.00000</TotalImpuesto>
    <TotalComprobante>12750.00000</TotalComprobante>
  </ResumenFactura>
</FacturaElectronica>`

describe('parseClave', () => {
  it('splits a valid clave', () => {
    expect(parseClave(CLAVE)).toEqual({
      date: '2026-03-05', issuerId: '3101123456', consecutivo: '00100001010000004512', docType: '01',
    })
  })
  it('rejects bad country, date or type', () => {
    expect(parseClave(CLAVE.replace(/^506/, '507'))).toBeNull()
    expect(parseClave('506' + '320326' + CLAVE.slice(9))).toBeNull()
    expect(parseClave(CLAVE.slice(0, 29) + '77' + CLAVE.slice(31))).toBeNull()
    expect(parseClave(CLAVE.slice(0, 49))).toBeNull()
  })
})

describe('parseHaciendaXml', () => {
  it('reads an electronic invoice', () => {
    const d = parseHaciendaXml(XML)!
    expect(d).toMatchObject({
      source: 'xml', clave: CLAVE, invoiceNumber: '00100001010000004512', date: '2026-03-05',
      provider: 'Farmacia Salud & Vida', providerId: '3101123456', amount: 12750, currency: 'CRC',
      kind: 'medicamento', description: 'Amoxicilina 500 mg, Ibuprofeno 400 mg',
    })
    expect(d.warnings).toEqual([])
  })
  it('handles namespace prefixes and no trade name', () => {
    const xml = XML.replace(/<NombreComercial>.*<\/NombreComercial>/, '')
      .replace(/<(\/?)(\w+)/g, '<$1fe:$2').replace('<?fe:xml', '<?xml')
    const d = parseHaciendaXml(xml)!
    expect(d.provider).toBe('FARMACIAS SALUD TOTAL SOCIEDAD ANONIMA')
    expect(d.amount).toBe(12750)
  })
  it('reads the Hacienda acceptance message', () => {
    const d = parseHaciendaXml(`<MensajeHacienda><Clave>${CLAVE}</Clave><NombreEmisor>Laboratorio Clínico Echandi</NombreEmisor>
      <NumeroCedulaEmisor>003101123456</NumeroCedulaEmisor><MontoTotalFactura>30000.00</MontoTotalFactura></MensajeHacienda>`)!
    expect(d).toMatchObject({ amount: 30000, providerId: '3101123456', kind: 'examen', invoiceNumber: '00100001010000004512' })
    expect(d.warnings.length).toBe(1)
  })
  it('flags dollars and credit notes', () => {
    const usd = parseHaciendaXml(XML.replace('<CodigoMoneda>CRC', '<CodigoMoneda>USD'))!
    expect(usd.currency).toBe('USD')
    const nc = parseHaciendaXml(XML.replace(/FacturaElectronica/g, 'NotaCreditoElectronica'))!
    expect(nc.warnings[0]).toMatch(/crédito/)
  })
  it('ignores other XML', () => {
    expect(parseHaciendaXml('<note><to>x</to></note>')).toBeNull()
  })
})

describe('text helpers', () => {
  it('finds a clave split by OCR spaces', () => {
    expect(findClave(`Clave: 5060503 2600310 1123456 0010000101 00000 04512 187654321`)).toBe(CLAVE)
    expect(findClave('Tel 2222-3333 cédula 3-101-123456')).toBeNull()
  })

  it.each([
    ['Subtotal 10 000,00\nIVA 13% 1 300,00\nTotal 11 300,00', 11300],
    ['SUBTOTAL ₡12,500.00\nTOTAL IMPUESTO ₡250.00\nTOTAL COMPROBANTE ₡12,750.00\nEfectivo 20,000.00\nVuelto 7,250.00', 12750],
    ['Total a pagar:\n₡ 45.500,50', 45500.5],
    ['Total líneas 3\nTotal 8.900', 8900],
    ['Sin montos aquí', null],
  ])('findTotal %#', (text, expected) => {
    expect(findTotal(text)).toBe(expected)
  })

  it.each([
    ['Fecha de emisión: 05/03/2026 10:22', '2026-03-05'],
    ['Impreso 2026-03-07\nFecha: 5-3-26', '2026-03-05'],
    ['San José, 5 de marzo de 2026', '2026-03-05'],
    ['31/02/2026', null],
  ])('findDate %#', (text, expected) => {
    expect(findDate(text)).toBe(expected)
  })

  it('finds the provider', () => {
    expect(findProvider('FACTURA ELECTRÓNICA\nLaboratorio Clínico San José S.A.\nCédula 3-101-123456')).toBe('Laboratorio Clínico San José S.A.')
    expect(findProvider('Razón social: Dra. Ana Mora\nTel 2222-3333')).toBe('Dra. Ana Mora')
  })

  it('guesses the kind', () => {
    expect(guessKind('Laboratorio Echandi')).toBe('examen')
    expect(guessKind('Farmacia Fischel')).toBe('medicamento')
    expect(guessKind('Honorarios médicos')).toBe('consulta')
    expect(guessKind('Óptica')).toBe('otro')
  })
})

describe('parseInvoiceText', () => {
  it('reads a printed electronic invoice', () => {
    const text = `Farmacia La Bomba S.A.\nCédula jurídica 3-101-123456\nFACTURA ELECTRÓNICA\nClave numérica: ${CLAVE}\n` +
      `Consecutivo: 00100001010000004512\nFecha: 05/03/2026\nAcetaminofén 500 mg  2  3.000,00\nSubtotal 3.000,00\nTotal 3.000,00`
    expect(parseInvoiceText(text, 'pdf')).toMatchObject({
      invoiceNumber: '00100001010000004512', date: '2026-03-05', provider: 'Farmacia La Bomba S.A.',
      providerId: '3101123456', amount: 3000, kind: 'medicamento', currency: 'CRC', warnings: [],
    })
  })
  it('falls back to a plain invoice number and warns on photos', () => {
    const d = parseInvoiceText('Consultorio Dr. Pérez\nFactura N° 000123\n12/01/2026\nConsulta general\nTotal ₡40 000', 'ocr')
    expect(d).toMatchObject({ invoiceNumber: '000123', amount: 40000, date: '2026-01-12', kind: 'consulta' })
    expect(d.warnings).toEqual(['Leído de una foto: revisa monto y número.'])
  })
})

describe('real-looking OCR text', () => {
  it('reads a clinic invoice photo', () => {
    const text = 'x Ajustar 2/2\n\nCLINICA SAN JOSE - FACTURA 00123\n\nConsulta especialidad ......... linea 1 $ 120.00\n' +
      'Consulta especialidad ......... linea 2 $ 127.00\n\nTOTAL $ 3,450.00\nMejorado Grises Blanco y negro'
    expect(parseInvoiceText(text, 'ocr')).toMatchObject({
      provider: 'CLINICA SAN JOSE', invoiceNumber: '00123', amount: 3450, currency: 'USD', kind: 'consulta',
    })
  })
})

describe('invoiceKey', () => {
  it('matches the XML and its printed copy', () => {
    expect(invoiceKey({ clave: CLAVE, invoiceNumber: null })).toBe('00100001010000004512')
    expect(invoiceKey({ clave: null, invoiceNumber: '00100001010000004512' })).toBe('00100001010000004512')
  })
})

describe('mergeReadings', () => {
  it('joins the XML with the photo of the same invoice and keeps the page', () => {
    const photo = parseInvoiceText(`Farmacia X\nClave ${CLAVE}\nTotal 12.700`, 'ocr')
    const xml = parseHaciendaXml(XML)!
    const other = parseInvoiceText('Laboratorio Y\nFactura N° 99\nTotal 5000', 'pdf')
    const out = mergeReadings([
      { pageId: 'p1', name: 'foto.jpg', data: photo },
      { pageId: 'p2', name: 'lab.pdf', data: other },
      { pageId: null, name: 'factura.xml', data: xml },
    ])
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ pageId: 'p1', name: 'foto.jpg' })
    expect(out[0].data).toMatchObject({ source: 'xml', amount: 12750, provider: 'Farmacia Salud & Vida', warnings: [] })
    expect(out[1].pageId).toBe('p2')
  })
})

describe('provider catalog', () => {
  const prov = (id: string, name: string, tax_id: string | null = null, archived = false) =>
    ({ id, name, tax_id, archived, kind: 'otro', owner_id: 'u', created_at: '' }) as Provider
  const list = [prov('a', 'Farmacia Fischel', '3-101-000111'), prov('b', 'Laboratorio Echandi'), prov('c', 'Hospital Viejo', null, true)]

  it('matches by cédula, then by name', () => {
    expect(matchProvider(list, { provider: 'otro nombre', providerId: '3101000111' })?.id).toBe('a')
    expect(matchProvider(list, { provider: 'LABORATORIO ECHANDI S.A.', providerId: null })?.id).toBe('b')
    expect(matchProvider(list, { provider: 'Hospital Viejo', providerId: null })).toBeNull()
    expect(matchProvider(list, { provider: null, providerId: null })).toBeNull()
  })
  it('guesses the provider type', () => {
    expect(guessProviderKind('Farmacia Sucre', 'otro')).toBe('farmacia')
    expect(guessProviderKind('Dra. Ana Mora', 'consulta')).toBe('consultorio')
    expect(guessProviderKind('ACME S.A.', 'examen')).toBe('laboratorio')
  })
})
