import { useEffect, useState } from 'react'
import { pushSupport, currentSubscription, enablePush } from '../lib/push'
import { errorText } from '../lib/errors'
import { confirmSaved } from '../lib/motion'
import Icon from './Icon'

const KEY = 'pushAsked'
const asked = () => { try { return !!localStorage.getItem(KEY) } catch { return true } }

// Ruta på Idag som erbjuder notiser i den här telefonen. "Nej tack" tar bort den för gott (finns kvar under Familj).
export default function PushCard({ me }) {
  const [show, setShow] = useState(null) // null | 'ok' | 'install'
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (asked() || me.role === 'child') return
    const support = pushSupport()
    if (support === 'install') return setShow('install')
    if (support !== 'ok' || Notification.permission === 'denied') return
    let on = true
    // Service workern kan saknas (t.ex. privat läge): då visas ingen ruta
    navigator.serviceWorker.getRegistration().then((r) => r && currentSubscription()).then((sub) => { if (on && sub === null) setShow('ok') }).catch(() => {})
    return () => { on = false }
  }, [me.id])
  if (!show) return null
  const close = () => { try { localStorage.setItem(KEY, '1') } catch { /* */ } setShow(null) }
  const turnOn = async () => {
    setBusy(true)
    try { await enablePush(me); close(); confirmSaved('Notiser är på') } catch (e) { setMsg(e.code ? errorText(e) : e.message) }
    setBusy(false)
  }
  return (
    <div className="card stack push-card">
      <strong className="row"><Icon name="bell" size={18} /> Vill du ha notiser i den här telefonen?</strong>
      <span className="muted small">{show === 'install' ? 'Öppna appen i Safari, tryck på dela-knappen och välj Lägg till på hemskärmen. Slå sedan på notiser där.' : 'Du får en sammanfattning på morgonen och påminnelser om händelser, byten och hämtningar.'}</span>
      {msg && <span className="error small">{msg}</span>}
      <div className="row wrap">
        {show === 'ok' && <button className="primary" onClick={turnOn} disabled={busy}>Slå på notiser</button>}
        <button onClick={close}>Nej tack</button>
      </div>
    </div>
  )
}
