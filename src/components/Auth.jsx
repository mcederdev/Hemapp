import { useState } from 'react'
import { supabase } from '../supabase'
import { authError } from '../lib/authError'

const BUTTON = { login: 'Logga in', signup: 'Skapa konto', forgot: 'Skicka länk' }

export default function Auth({ initialMode = 'login', initialMsg = '', onBack = null }) {
  const [mode, setMode] = useState(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState(initialMsg)
  const [busy, setBusy] = useState(false)
  const go = (m) => { setMode(m); setMsg('') }

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setMsg('')
    if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
      setBusy(false)
      return setMsg(error ? authError(error) : 'Finns det ett konto med den adressen kommer det ett mejl med en länk. Titta även i skräpposten.')
    }
    const fn = mode === 'login' ? supabase.auth.signInWithPassword : supabase.auth.signUp
    const { data, error } = await fn.call(supabase.auth, { email, password, options: { emailRedirectTo: window.location.origin } })
    setBusy(false)
    if (error) return setMsg(authError(error))
    if (mode === 'signup' && !data.session) setMsg('Kolla din mejl och bekräfta kontot, logga sedan in.')
  }

  return (
    <div className="center">
      <form className="card stack" onSubmit={submit}>
        <h1>🏡 Hemappen</h1>
        {mode === 'forgot' && <p className="muted small">Skriv din e-post, så får du en länk där du väljer ett nytt lösenord.</p>}
        <input type="email" placeholder="E-post" aria-label="E-post" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        {mode !== 'forgot' && <input type="password" placeholder="Lösenord (minst 6 tecken)" aria-label="Lösenord" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
        <button className="primary" disabled={busy}>{BUTTON[mode]}</button>
        {msg && <p className="muted" role="status">{msg}</p>}
        {mode === 'login' && <button type="button" className="link" onClick={() => go('forgot')}>Glömt lösenordet?</button>}
        <button type="button" className="link" onClick={() => go(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'Inget konto? Skapa ett' : mode === 'signup' ? 'Har du konto? Logga in' : 'Tillbaka till inloggningen'}
        </button>
        {onBack && <button type="button" className="link muted" onClick={onBack}>← Vad är Hemappen?</button>}
      </form>
    </div>
  )
}

// Visas när man kommit hit via länken i återställningsmejlet
export function NewPassword({ onDone }) {
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setMsg('')
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setMsg(authError(error))
    onDone()
  }
  return (
    <div className="center">
      <form className="card stack" onSubmit={submit}>
        <h1>Nytt lösenord</h1>
        <input type="password" placeholder="Nytt lösenord (minst 6 tecken)" aria-label="Nytt lösenord" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete="new-password" autoFocus />
        <button className="primary" disabled={busy}>Spara och fortsätt</button>
        {msg && <p className="error" role="status">{msg}</p>}
      </form>
    </div>
  )
}
