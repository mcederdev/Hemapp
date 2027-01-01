import { useMemo, useState } from 'react'
import { useTable } from '../useTable'
import { regsByMonth } from '../lib/trainOvertime'
import { swapTour } from '../lib/tourSwap'
import { confirmSaved } from '../lib/motion'

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const nextDay = (day) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + 1); return dayOf(d) }

// "Byt tur" på ett jobbpass: raden fälls ut på plats, man skriver turnumret och ser direkt vilka tider
// förteckningen ger innan man sparar. Förteckningen laddas först när raden fälls ut.
export default function TourSwap({ occ, events, householdId, me, onSwapped }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button onClick={() => setOpen(true)}>🔁 Byt tur</button>
  return <SwapForm occ={occ} events={events} householdId={householdId} me={me} onSwapped={onSwapped} onCancel={() => setOpen(false)} />
}

function SwapForm({ occ, events, householdId, me, onSwapped, onCancel }) {
  const regT = useTable('tour_registers', householdId, 'uploaded_at')
  const regs = useMemo(() => regsByMonth(regT.rows.filter((r) => r.member_id === me.id)), [regT.rows, me.id])
  const [val, setVal] = useState('')
  const [saving, setSaving] = useState(false)
  const day = dayOf(occ.start)
  const month = MONTHS[occ.start.getMonth()]
  const res = val.trim() ? swapTour(regs, val, day) : null
  const ok = res && !res.error
  const missing = !regT.loading && !regs[day.slice(0, 7)]

  const save = async (e) => {
    e.preventDefault()
    if (!ok || saving) return
    setSaving(true)
    const starts = new Date(`${day}T${res.start}`), ends = new Date(`${res.endNextDay ? nextDay(day) : day}T${res.end}`)
    const done = await events.update(occ.id, { title: res.name, starts_at: starts.toISOString(), ends_at: ends.toISOString(), reminded_at: null })
    setSaving(false)
    if (!done) return
    confirmSaved(`Bytt till ${res.name}`)
    onSwapped?.()
  }

  return (
    <form className="card stack tour-swap" onSubmit={save}>
      <strong>🔁 Byt tur {occ.start.getDate()} {month}</strong>
      {missing
        ? <p className="muted small">Turförteckningen för {month} är inte uppladdad. Ladda upp den under Pengar &amp; bil → Övertid, så går det att byta tur här.</p>
        : <>
          <input placeholder="Turnummer, t.ex. 544" aria-label="Turnummer" value={val} onChange={(e) => setVal(e.target.value)}
            autoFocus autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="done" disabled={regT.loading} />
          <p className="small" aria-live="polite">
            {regT.loading ? <span className="muted">Hämtar turförteckningen…</span>
              : !res ? <span className="muted">Nu: {occ.title}. Skriv den nya turens nummer, stora eller små bokstäver spelar ingen roll.</span>
              : res.error === 'notfound' ? <span className="muted">Hittar ingen {res.name} i förteckningen för {month}.</span>
              : ok && <>
                <strong>{res.name}</strong> {res.start}–{res.end}{res.endNextDay ? ' (slutar nästa dag)' : ''}
                {res.otherDay && <span className="muted"> · går inte den {occ.start.getDate()}:e enligt förteckningen, tiderna är från den {res.otherDay}:e</span>}
              </>}
          </p>
        </>}
      <div className="row">
        <button type="button" className="grow" onClick={onCancel}>Avbryt</button>
        {!missing && <button className="primary grow" disabled={!ok || saving}>{saving ? 'Sparar…' : ok ? `Byt till ${res.name}` : 'Byt'}</button>}
      </div>
    </form>
  )
}
