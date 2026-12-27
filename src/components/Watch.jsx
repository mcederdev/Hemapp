import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import Expand from './Expand'
import Icon from './Icon'
import { confirmSaved } from '../lib/motion'
import { errorText } from '../lib/errors'

// Apple Watch: koppla klockan med en sexsiffrig kod, och se och ta bort kopplade klockor.
// Andra tåg än turens följer man med tågnummer direkt i klockan.
// Visas bara för den som har ett turregister eller redan en klocka, så att menyn hålls kort för andra.
export default function WatchSettings({ me }) {
  const [devices, setDevices] = useState(null)
  const [show, setShow] = useState(false)
  const load = useCallback(async () => {
    const [d, r] = await Promise.all([
      supabase.from('watch_devices').select('id, name, created_at, last_seen_at').eq('member_id', me.id).order('created_at'),
      supabase.from('tour_registers').select('month').eq('member_id', me.id).limit(1)
    ])
    setDevices(d.data || [])
    setShow(Boolean(r.data?.length || d.data?.length))
    return d.data || []
  }, [me.id])
  useEffect(() => { load().catch(() => {}) }, [load])
  if (!show) return null
  const summary = devices?.length ? (devices.length === 1 ? devices[0].name : `${devices.length} klockor`) : 'Ingen klocka kopplad'
  return (
    <Expand title="Apple Watch" icon="repeat" summary={summary}>
      <Pairing devices={devices} reload={load} />
      <Devices devices={devices} setDevices={setDevices} />
    </Expand>
  )
}

// Koden gäller 5 minuter och en gång. Medan den visas tittar vi efter en ny klocka var 3:e sekund.
function Pairing({ devices, reload }) {
  const [code, setCode] = useState(null) // { code, expires }
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const known = useRef(new Set())
  useEffect(() => { known.current = new Set((devices || []).map((d) => d.id)) }, [code]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!code) return
    const tick = async () => {
      const s = Math.max(0, Math.round((code.expires - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) return
      const list = await reload().catch(() => null)
      if (list?.some((d) => !known.current.has(d.id))) { setCode(null); confirmSaved('Klockan är kopplad') }
    }
    tick()
    const t = setInterval(() => { if (!document.hidden) tick() }, 3000)
    const s = setInterval(() => setLeft(Math.max(0, Math.round((code.expires - Date.now()) / 1000))), 1000)
    return () => { clearInterval(t); clearInterval(s) }
  }, [code, reload])

  const start = async () => {
    setBusy(true); setMsg('')
    const { data, error } = await supabase.functions.invoke('min-tur', { body: { action: 'pair_start' } })
    setBusy(false)
    if (error || !data?.code) { setMsg(data?.message || errorText(error) || 'Kunde inte ta fram en kod'); return }
    setCode({ code: data.code, expires: Date.parse(data.expires_at) })
  }

  if (code && left > 0) {
    return (
      <div className="watch-code" role="status">
        <p className="muted small">Skriv koden i klockappen. Den gäller {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} till och bara en gång.</p>
        <p className="watch-digits" aria-label={`Kod ${code.code.split('').join(' ')}`}>{code.code.slice(0, 3)} {code.code.slice(3)}</p>
        <button className="link" onClick={() => setCode(null)}>Avbryt</button>
      </div>
    )
  }
  return (
    <div className="stack">
      {code && <p className="muted small">Koden gick ut. Ta fram en ny.</p>}
      <button className="primary wide" onClick={start} disabled={busy}>{busy ? 'Tar fram kod …' : 'Koppla klocka'}</button>
      {msg && <p className="small warn">{msg}</p>}
    </div>
  )
}

const dateText = (s) => new Date(s).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })
const timeText = (s) => new Date(s).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Devices({ devices, setDevices }) {
  if (!devices?.length) return null
  // En borttagen klocka kommer inte åt något längre och visar kopplingen igen nästa gång den hämtar
  const remove = async (d) => {
    if (!confirm(`Ta bort ${d.name}? Klockan måste kopplas igen för att visa tågen.`)) return
    setDevices(devices.filter((x) => x.id !== d.id))
    const { error } = await supabase.from('watch_devices').delete().eq('id', d.id)
    if (error) { setDevices(devices); alert(errorText(error)); return }
    confirmSaved('Klockan är borttagen')
  }
  return (
    <>
      <h4 className="more-group">Kopplade klockor</h4>
      <ul className="list">
        {devices.map((d) => (
          <li key={d.id} className="row">
            <span className="grow"><strong>{d.name}</strong><br /><span className="muted small">Kopplad {dateText(d.created_at)}{d.last_seen_at ? ` · senast ${timeText(d.last_seen_at)}` : ''}</span></span>
            <button className="icon-btn" onClick={() => remove(d)} aria-label={`Ta bort ${d.name}`}><Icon name="trash" size={18} /></button>
          </li>
        ))}
      </ul>
    </>
  )
}
