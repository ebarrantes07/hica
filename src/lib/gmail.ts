/**
 * Sends mail from the signed-in person's own Gmail account with the Gmail API, entirely from the
 * browser: Google Identity Services gives a short-lived access token (scope gmail.send only, which
 * can send but cannot read the mailbox) and the message goes to Gmail as a raw MIME upload.
 *
 * Needs an OAuth "Web application" client ID from Google Cloud in VITE_GOOGLE_CLIENT_ID (or in
 * GOOGLE_CLIENT_ID below), with this site listed under "Authorized JavaScript origins".
 */

/** The client ID is public by design (it is visible in every Google sign-in URL). */
const GOOGLE_CLIENT_ID = '383691818461-j2htqev93audeis24gi9a1ruavuntqva.apps.googleusercontent.com'

export const gmailClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || GOOGLE_CLIENT_ID
export const gmailConfigured = Boolean(gmailClientId)

const SCOPES = 'https://www.googleapis.com/auth/gmail.send email'
const ACCOUNT_KEY = 'hica.gmail.account'

/** Gmail rejects messages over 25 MB; base64 makes the attachment about 4/3 bigger. */
export const GMAIL_MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024

// ---------------------------------------------------------------------------
// MIME
// ---------------------------------------------------------------------------

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text))
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(out)
}

/** RFC 2047 encoded-word for headers that may carry accents ("Reclamo – José"). */
export function encodeHeader(text: string): string {
  // oxlint-disable-next-line no-control-regex -- checking for plain ASCII
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${utf8ToBase64(text)}?=`
}

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, '$&\r\n')

export interface MailMessage {
  to: string[]
  cc?: string[]
  subject: string
  body: string
  attachment?: { name: string; type: string; bytes: Uint8Array }
}

/** Builds a multipart/mixed message (text body + one attachment) ready for Gmail's raw upload. */
export function buildMime(msg: MailMessage, boundary = `hica_${crypto.randomUUID()}`): string {
  const headers = [
    `To: ${msg.to.join(', ')}`,
    ...(msg.cc?.length ? [`Cc: ${msg.cc.join(', ')}`] : []),
    `Subject: ${encodeHeader(msg.subject)}`,
    'MIME-Version: 1.0',
  ]
  const text = [
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(utf8ToBase64(msg.body.replace(/\r?\n/g, '\r\n'))),
  ].join('\r\n')
  if (!msg.attachment) return [...headers, text].join('\r\n')

  const name = encodeHeader(msg.attachment.name).replace(/"/g, '')
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    text,
    `--${boundary}`,
    `Content-Type: ${msg.attachment.type}; name="${name}"`,
    `Content-Disposition: attachment; filename="${name}"`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(bytesToBase64(msg.attachment.bytes)),
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

/** Splits "a@x.com, b@y.com; c@z.com" into addresses. */
export function parseAddresses(text: string): string[] {
  return text.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean)
}

export const isEmail = (s: string) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(s)

/** Link that opens the mail app with everything but the attachment filled in. */
export function mailtoUrl({ to, cc = [], subject, body }: Pick<MailMessage, 'to' | 'cc' | 'subject' | 'body'>): string {
  const list = (a: string[]) => a.map((x) => encodeURIComponent(x).replace(/%40/g, '@')).join(',')
  return `mailto:${list(to)}?${cc.length ? `cc=${list(cc)}&` : ''}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

// ---------------------------------------------------------------------------
// Google sign-in (token only, no Google login for the app itself)
// ---------------------------------------------------------------------------

interface TokenResponse { access_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string }
interface TokenClient { requestAccessToken: (o?: { prompt?: string; login_hint?: string }) => void }
declare global {
  interface Window {
    google?: { accounts: { oauth2: {
      initTokenClient: (cfg: {
        client_id: string
        scope: string
        callback: (r: TokenResponse) => void
        error_callback?: (e: { type: string; message?: string }) => void
      }) => TokenClient
      revoke: (token: string, done?: () => void) => void
    } } }
  }
}

let gisPromise: Promise<void> | undefined
/** Loads Google's sign-in script once. Call it early (e.g. when the send dialog opens) so the popup opens right on tap. */
export function loadGoogle(): Promise<void> {
  gisPromise ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { gisPromise = undefined; reject(new Error('No se pudo cargar el inicio de sesión de Google. Revisa la conexión.')) }
    document.head.appendChild(s)
  })
  return gisPromise
}

let token: { value: string; expires: number } | undefined

export const hasValidToken = () => !!token && token.expires > Date.now() + 60_000

/** The Gmail address used last time, to show it and to skip the account picker. */
export function rememberedAccount(): string | undefined {
  try { return localStorage.getItem(ACCOUNT_KEY) ?? undefined } catch { return undefined }
}

/**
 * Gets an access token, opening Google's popup when needed. Must be called straight from a tap
 * (no awaits before it) or the browser may block the popup; loadGoogle() must have finished.
 */
export function requestToken(): Promise<string> {
  if (hasValidToken()) return Promise.resolve(token!.value)
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) return Promise.reject(new Error('Google todavía está cargando. Intenta de nuevo en un momento.'))
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: gmailClientId,
      scope: SCOPES,
      callback: (r) => {
        if (!r.access_token) {
          reject(new Error(r.error === 'access_denied'
            ? 'No se dio permiso para enviar desde Gmail.'
            : `Google no dio permiso (${r.error_description ?? r.error ?? 'error'}).`))
          return
        }
        if (!r.scope?.includes('gmail.send')) {
          oauth2.revoke(r.access_token)
          reject(new Error('Google no dio permiso para enviar correo. Toca Enviar otra vez y, en la ventana de Google, '
            + 'marca la casilla «Enviar correo electrónico en tu nombre».'))
          return
        }
        token = { value: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 }
        resolve(r.access_token)
      },
      error_callback: (e) => reject(new Error(e.type === 'popup_closed'
        ? 'Se cerró la ventana de Google antes de terminar.'
        : e.type === 'popup_failed_to_open'
          ? 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.'
          : `Error de Google: ${e.message ?? e.type}`)),
    })
    const hint = rememberedAccount()
    client.requestAccessToken({ prompt: hint ? '' : 'select_account', ...(hint ? { login_hint: hint } : {}) })
  })
}

/** Forgets the token and the remembered account (to switch Gmail accounts). */
export function forgetGmail() {
  if (token) window.google?.accounts?.oauth2.revoke(token.value)
  token = undefined
  try { localStorage.removeItem(ACCOUNT_KEY) } catch { /* ignore */ }
}

export class GmailError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

function gmailMessage(status: number, detail: string): string {
  if (status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(detail)) {
    return 'La API de Gmail no está habilitada en el proyecto de Google Cloud. Habilítala en '
      + 'console.cloud.google.com/apis/library/gmail.googleapis.com y espera unos minutos.'
  }
  if (status === 403 && /insufficient/i.test(detail)) {
    token = undefined
    return 'Falta el permiso de enviar correo. Toca Enviar otra vez y marca la casilla de enviar correo en la ventana de Google.'
  }
  return `Gmail rechazó el envío (${status}${detail ? `: ${detail}` : ''}).`
}

async function google<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token?.value}` } })
  } catch {
    throw new Error('No se pudo conectar con Gmail. Revisa la conexión a internet e intenta de nuevo.')
  }
  if (res.status === 401) {
    token = undefined
    throw new Error('El permiso de Gmail venció. Toca Enviar otra vez.')
  }
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.json())?.error?.message ?? '' } catch { /* ignore */ }
    throw new GmailError(res.status, gmailMessage(res.status, detail))
  }
  return res.json() as Promise<T>
}

/** The address of the Gmail account behind the current token. */
export async function accountEmail(): Promise<string | undefined> {
  const info = await google<{ email?: string }>('https://www.googleapis.com/oauth2/v3/userinfo').catch(() => undefined)
  if (info?.email) try { localStorage.setItem(ACCOUNT_KEY, info.email) } catch { /* ignore */ }
  return info?.email
}

/** Sends the message; it lands in the person's Gmail "Sent" folder. Returns Gmail's message id. */
export async function sendGmail(msg: MailMessage): Promise<string> {
  const mime = buildMime(msg)
  // The plain JSON endpoint returns readable errors (with CORS headers); the /upload one hides them
  // from the browser as "Failed to fetch", so it is only used when the message is too big for JSON.
  const raw = btoa(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  try {
    const r = await google<{ id: string }>('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw }),
    })
    return r.id
  } catch (e) {
    if (!(e instanceof GmailError && e.status === 413)) throw e
  }
  const r = await google<{ id: string }>(
    'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
    { method: 'POST', headers: { 'Content-Type': 'message/rfc822' }, body: mime },
  )
  return r.id
}
