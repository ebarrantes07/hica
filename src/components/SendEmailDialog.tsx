import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { saveCatalog } from '../data/api'
import { keys } from '../data/queries'
import type { Insurer } from '../data/types'
import {
  GMAIL_MAX_ATTACHMENT_BYTES, accountEmail, forgetGmail, gmailConfigured, isEmail, loadGoogle, mailtoUrl, parseAddresses,
  rememberedAccount, requestToken, sendGmail,
} from '../lib/gmail'
import { Dialog } from './Dialog'

type Via = 'gmail' | 'compartir' | 'otra'

export function SendEmailDialog({ file, insurer, subject: subject0, body: body0, onSent, onClose }: {
  file: File
  insurer?: Insurer
  subject: string
  body: string
  /** Called once the message left (Gmail) or was handed to another app (share sheet). */
  onSent: (to: string, via: Via) => Promise<void> | void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const [to, setTo] = useState(insurer?.claims_email ?? '')
  const [cc, setCc] = useState(insurer?.cc_email ?? '')
  const [subject, setSubject] = useState(subject0)
  const [body, setBody] = useState(body0)
  const [saveTo, setSaveTo] = useState(!!insurer && !insurer.claims_email)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [done, setDone] = useState<string>()
  const [account, setAccount] = useState(rememberedAccount())

  useEffect(() => { if (gmailConfigured) loadGoogle().catch((e) => setError(e.message)) }, [])

  const addresses = parseAddresses(to)
  const validTo = addresses.length > 0 && addresses.every(isEmail)
  // Nobody needs the same message twice.
  const copies = parseAddresses(cc).filter((a) => !addresses.includes(a))
  const validCc = copies.every(isEmail)
  const recipients = addresses.join(', ') + (copies.length ? ` (CC: ${copies.join(', ')})` : '')
  const changed = !!insurer && (to.trim() !== (insurer.claims_email ?? '') || cc.trim() !== (insurer.cc_email ?? ''))
  const tooBig = file.size > GMAIL_MAX_ATTACHMENT_BYTES
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  const rememberAddress = async () => {
    if (!insurer || !saveTo || !changed || !validTo || !validCc) return
    try {
      await saveCatalog('insurers', { id: insurer.id, claims_email: to.trim(), cc_email: cc.trim() || null } as never)
      qc.invalidateQueries({ queryKey: keys.catalog('insurers') })
    } catch (e) { console.warn('No se pudieron guardar los correos de la aseguradora', e) }
  }

  const sendWithGmail = () => {
    if (!validTo) { setError('Revisa el correo de destino.'); return }
    if (!validCc) { setError('Revisa el correo de la copia (CC).'); return }
    if (tooBig) { setError('El PDF pasa del límite de Gmail (25 MB). Descárgalo y envíalo en partes.'); return }
    setError(undefined); setBusy('Conectando con Gmail…')
    // No await before this: the Google popup must open straight from the tap.
    const token = requestToken()
    ;(async () => {
      try {
        await token
        const from = await accountEmail()
        if (from) setAccount(from)
        setBusy('Enviando…')
        await sendGmail({
          to: addresses, cc: copies, subject, body,
          attachment: { name: file.name, type: 'application/pdf', bytes: new Uint8Array(await file.arrayBuffer()) },
        })
        await rememberAddress()
        await onSent(recipients, 'gmail')
        setDone(`Enviado a ${recipients}${from ? ` desde ${from}` : ''}. Queda una copia en Enviados de Gmail.`)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(undefined)
      }
    })()
  }

  /** Share sheet (phones): the person picks Gmail or another app; the PDF goes attached. */
  const shareToApp = async () => {
    setError(undefined)
    try {
      await navigator.clipboard?.writeText(to).catch(() => {})
      await navigator.share({ files: [file], title: subject, text: body })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setError('No se pudo abrir otra app. Descarga el PDF y adjúntalo a mano.')
      return
    }
    await rememberAddress()
    await onSent(recipients, 'compartir')
    setDone(`Se pasó el PDF a la otra app. Si no lo enviaste, márcalo después. (Se copió ${to.trim() || 'el destinatario'} para pegarlo.)${copies.length ? ` Agrega la copia a mano: ${copies.join(', ')}.` : ''}`)
  }

  /** Last resort (computers without share sheet): opens the mail app with the text and downloads the PDF to attach. */
  const mailtoWithDownload = async () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file); a.download = file.name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    await rememberAddress()
    window.location.href = mailtoUrl({ to: addresses, cc: copies, subject, body })
    setDone(`Se abrió tu app de correo y se descargó ${file.name}. Adjúntalo antes de enviar y luego marca el reclamo como presentado.`)
  }

  if (done) {
    return (
      <Dialog title="Correo" onClose={onClose}>
        <p className="ok-note" role="status">✓ {done}</p>
        <div className="row end"><button className="btn primary" onClick={onClose}>Listo</button></div>
      </Dialog>
    )
  }

  return (
    <Dialog title="Enviar por correo" onClose={busy ? () => {} : onClose}>
      <div className="form">
        <label>
          Para *
          <input type="email" multiple required value={to} onChange={(e) => setTo(e.target.value)}
            placeholder="reclamos@aseguradora.com" autoComplete="email" />
        </label>
        <label>
          Copia (CC)
          <input type="email" multiple value={cc} onChange={(e) => setCc(e.target.value)}
            placeholder="tu@correo.com" autoComplete="email" />
        </label>
        {changed && (
          <label className="check">
            <input type="checkbox" checked={saveTo} onChange={(e) => setSaveTo(e.target.checked)} />
            Guardar estos correos para {insurer.name}
          </label>
        )}
        {!insurer && <p className="muted small">Tip: elige la aseguradora del reclamo y guarda su correo para que se llene solo.</p>}
        <label>
          Asunto
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label>
          Mensaje
          <textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <p className="muted small">📎 {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>
        {error && <p className="alert" role="alert">{error}</p>}

        {gmailConfigured ? (
          <>
            <button type="button" className="btn primary" disabled={!!busy || !validTo || !validCc} onClick={sendWithGmail}>
              {busy ?? 'Enviar desde Gmail'}
            </button>
            <p className="muted small center">
              {account ? <>Sale desde <strong>{account}</strong> · <button type="button" className="link-btn"
                onClick={() => { forgetGmail(); setAccount(undefined) }}>cambiar cuenta</button></> : 'Google te pedirá permiso la primera vez.'}
            </p>
          </>
        ) : (
          <p className="muted small">El envío directo desde Gmail todavía no está configurado; mientras tanto usa tu app de correo.</p>
        )}
        <div className="row center">
          {canShare
            ? <button type="button" className={gmailConfigured ? 'link-btn' : 'btn primary wide'} disabled={!!busy} onClick={shareToApp}>
                Usar otra app de correo…
              </button>
            : <button type="button" className={gmailConfigured ? 'link-btn' : 'btn primary wide'} disabled={!!busy || !validTo || !validCc} onClick={mailtoWithDownload}>
                Abrir mi app de correo
              </button>}
        </div>
      </div>
    </Dialog>
  )
}
