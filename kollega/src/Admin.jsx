import { useState } from 'react'
import { API } from './App.jsx'

// Bara för den som laddar upp månadens turregister (?admin i adressen). Koden är kollega_admin i app_secrets.
export default function Admin() {
  const [code, setCode] = useState(() => sessionStorage.getItem('otob:admin') || '')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function upload(e) {
    const f = e.target.files?.[0]
    if (!f) return
    setBusy(true); setMsg('Läser turregistret …')
    sessionStorage.setItem('otob:admin', code)
    try {
      // 1. Vercel tolkar PDF:en (sparar inget). 2. Databasen sparar turerna om adminkoden stämmer.
      const r = await fetch('/api/turregister', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: f })
      const reg = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(reg.error || `Fel ${r.status}`)
      setMsg(`Läste ${reg.month}: ${reg.count} turvarianter. Sparar …`)
      const r2 = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'save_register', admin: code, register: reg }) })
      const d = await r2.json().catch(() => ({}))
      if (!r2.ok) throw new Error(d.error || `Fel ${r2.status}`)
      setMsg(`Sparat: ${reg.month}, ${reg.count} turvarianter (${reg.checked} stämmer mot registrets summor).`)
    } catch (err) { setMsg(err.message) } finally { setBusy(false); e.target.value = '' }
  }
  return (
    <main>
      <header><h1>Ladda upp turregister</h1><p className="muted">Ett register per månad. En ny uppladdning för samma månad ersätter den gamla.</p></header>
      <section className="card stack">
        <label className="row"><span>Adminkod</span><input type="password" value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <label className={busy || !code ? 'big-btn disabled' : 'big-btn'}>
          Välj turregister (PDF)
          <input type="file" accept="application/pdf" onChange={upload} hidden disabled={busy || !code} />
        </label>
        {msg && <p className="note">{msg}</p>}
      </section>
      <p><a href="/">Till räknaren</a></p>
    </main>
  )
}
