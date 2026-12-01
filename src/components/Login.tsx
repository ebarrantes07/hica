import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../lib/supabase'

function authMessage(msg: string): string {
  if (/invalid login credentials/i.test(msg)) return 'Correo o contraseña incorrectos.'
  if (/email not confirmed/i.test(msg)) return 'Falta confirmar el correo. Revisa tu bandeja de entrada.'
  if (/rate limit|too many/i.test(msg)) return 'Demasiados intentos. Espera un momento y vuelve a probar.'
  if (/fetch|network/i.test(msg)) return 'Sin conexión con el servidor.'
  if (/password should be at least/i.test(msg)) return 'La contraseña debe tener al menos 8 caracteres.'
  return msg
}

export function Login() {
  const [mode, setMode] = useState<'login' | 'reset'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [info, setInfo] = useState<string>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(undefined); setInfo(undefined)
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) setError(authMessage(error.message))
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin + window.location.pathname,
        })
        if (error) setError(authMessage(error.message))
        else setInfo('Si el correo está registrado, te llegará un enlace para crear una contraseña nueva.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen auth">
      <form className="card auth-card" onSubmit={submit}>
        <img src="/favicon.svg" alt="" className="auth-logo" />
        <h1>HICA</h1>
        <p className="muted">Reclamos de seguro médico</p>
        <label>
          Correo
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode === 'login' && (
          <label>
            Contraseña
            <input type="password" autoComplete="current-password" required value={password}
              onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        {info && <p className="info">{info}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Un momento…' : mode === 'login' ? 'Entrar' : 'Enviar enlace'}
        </button>
        <button type="button" className="link-btn" onClick={() => { setMode(mode === 'login' ? 'reset' : 'login'); setError(undefined); setInfo(undefined) }}>
          {mode === 'login' ? 'Olvidé mi contraseña' : 'Volver a iniciar sesión'}
        </button>
      </form>
    </div>
  )
}

export function SetPassword() {
  const { doneRecovering } = useAuth()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) { setError('Usa al menos 8 caracteres.'); return }
    setBusy(true); setError(undefined)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) setError(authMessage(error.message))
    else doneRecovering()
  }

  return (
    <div className="screen auth">
      <form className="card auth-card" onSubmit={submit}>
        <h1>Nueva contraseña</h1>
        <label>
          Contraseña nueva
          <input type="password" autoComplete="new-password" required minLength={8} value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="alert" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </form>
    </div>
  )
}

export function SetupNeeded() {
  return (
    <div className="screen auth">
      <div className="card auth-card">
        <h1>Falta configurar Supabase</h1>
        <p>Esta versión no tiene los datos de conexión. Define <code>VITE_SUPABASE_URL</code> y{' '}
          <code>VITE_SUPABASE_ANON_KEY</code> (ver <code>.env.example</code>) y vuelve a compilar.</p>
      </div>
    </div>
  )
}
