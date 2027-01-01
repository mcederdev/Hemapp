import { useState } from 'react'
import { supabase } from '../supabase'
import { prettyDay, monthName } from '../lib/dates'
import { splitOvertime, overtimePay, fmtH } from '../lib/overtime'
import { KIND_LABEL } from '../lib/turregister'
import { alertError } from '../lib/errors'
import { confirmSaved } from '../lib/motion'
import { suggestionNote } from '../lib/trainOvertime'

const hm = (d) => d.toTimeString().slice(0, 5)
const kr = (n) => Math.round(n).toLocaleString('sv-SE') + ' kr'
const monthLabel = (m) => { const s = monthName(m + '-01'); return s[0].toUpperCase() + s.slice(1) }

// Ekonomi → Övertid, förslag A (2026-12-26): förslagen ligger i Att göra, turregistret i en utfällbar rad.
// tours och suggestions räknas i Overtime.jsx (de behövs också för OB per månad).

// Förslag på övertid från försenade tåg: ett kort per förslag med Lägg till och Nej
export function TrainSuggestions({ me, regRows, reloadRegs, suggestions, ot, s, minMinutes }) {
  // Orsaken per förslag: Trafikverkets text som förval, Magnus bekräftar eller skriver en tydligare
  const [reasons, setReasons] = useState({})
  const reasonOf = (x) => reasons[x.key] ?? x.reason ?? ''
  const add = async (x) => {
    const note = suggestionNote(x, reasonOf(x))
    if (await ot.insert({ member_id: me.id, day: x.day, starts_at: x.start.toISOString(), ends_at: x.end.toISOString(), note, kvarts_min: x.kvartsMin || 0 })) confirmSaved('Övertid tillagd')
  }
  const dismiss = async (x) => {
    const row = regRows.find((r) => r.month === x.day.slice(0, 7))
    if (!row) return
    const { error } = await supabase.from('tour_registers').update({ dismissed: [...(row.dismissed || []), x.key] }).eq('member_id', me.id).eq('month', row.month)
    if (error) alertError(error); else reloadRegs()
  }
  return countedSuggestions(suggestions, minMinutes).map((x) => {
    const sp = splitOvertime(x.start, x.end, { minMinutes, kvartsMin: x.kvartsMin })
    return (
      <div key={x.key} className="card stack todo-card">
        <div className="row between"><span>Tåg {x.train} kom {x.delay} min sent</span>{!!s?.salary && <strong className="nowrap">{kr(overtimePay(sp, s))}</strong>}</div>
        <span className="muted small">{prettyDay(x.day)} · {hm(x.start)}–{hm(x.end)} {KIND_LABEL[x.kind] || x.kind} · {fmtH(x.minutes)}</span>
        <input aria-label={`Orsak till att tåg ${x.train} var sent`} placeholder="Orsak, t.ex. signalfel i Hässleholm" value={reasonOf(x)} onChange={(e) => setReasons({ ...reasons, [x.key]: e.target.value })} />
        {!reasonOf(x).trim() && <span className="muted small">Skriv orsaken, den blir motiveringen i IVU.</span>}
        {!!x.extra && <span className="muted small">Varav +{x.extra} min i Malmö: tåget klockas före plattformen, arbetet räknas tills dörrarna är frilagda.</span>}
        {x.kind.includes('kvartstid') && <span className="muted small">{x.kvartsMin} min i kvartstid ger övertid för ¾, eftersom kvartstiden redan är betald med ¼.</span>}
        <div className="row"><button className="primary grow" onClick={() => add(x)}>Lägg till</button><button onClick={() => dismiss(x)}>Nej</button></div>
      </div>
    )
  })
}
export const countedSuggestions = (list, minMinutes) => list.filter((x) => x.minutes >= minMinutes)

// Turregistret: ladda upp, hämta tågtider och se mina turer
export default function TrainRegister({ me, householdId, regRows, reloadRegs, tours, suggestions, hiddenShort = 0, minMinutes, reloadTrains }) {
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [showTours, setShowTours] = useState(false)
  const months = regRows.map((r) => r.month).sort().reverse()
  const upload = async (file) => {
    if (!file) return
    setBusy('upload'); setMsg(null)
    try {
      const r = await fetch('/api/turregister', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: file })
      const res = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(res.error || `Servern svarade ${r.status}`)
      const tours = res.tours.map(({ name, dag, days, segments, totals }) => ({ name, dag, days, segments, totals }))
      const { error } = await supabase.from('tour_registers').upsert({ member_id: me.id, household_id: householdId, month: res.month, station: res.station, tours, uploaded_at: new Date().toISOString() })
      if (error) throw error
      reloadRegs()
      confirmSaved(`${monthLabel(res.month)} inläst`)
      const note = `${monthLabel(res.month)}: ${res.count} turer inlästa${res.checked === res.count ? ', alla stämmer med registrets summor' : `, ${res.count - res.checked} stämmer inte med summorna och kan vara fel`}.`
      setMsg(note)
      fetchTimes(note)
    } catch (e) { alertError(e) } finally { setBusy(null) }
  }

  // Hämtar verkliga tider nu i stället för att vänta på nästa automatiska hämtning
  const fetchTimes = async (note = '') => {
    setBusy('fetch')
    const { data, error } = await supabase.functions.invoke('train-times', { body: {} })
    setBusy(null)
    const pre = note ? note + ' ' : ''
    if (error) { setMsg(pre + 'Kunde inte hämta tågtider just nu. De hämtas automatiskt var 30:e minut.'); return }
    reloadTrains()
    if (data?.legs === 0) setMsg(pre + 'Inga tåg i dina turer i går eller i dag.')
    else setMsg(pre + `Hämtade ${data?.fetched ?? 0} tåg, ${data?.arrived ?? 0} har kommit fram.`)
  }

  const short = suggestions.length - countedSuggestions(suggestions, minMinutes).length
  const past = tours.filter((t) => t.hasRegister && t.shift.start <= new Date()).sort((a, b) => b.shift.start - a.shift.start)

  return (
    <div className="stack train-ot">
      {!months.length && <p className="muted small">Ladda upp månadens turregister från SJ. Dina pass kopplas till turerna, och tågens verkliga tider hämtas från Trafikverket så att förseningar blir övertidsförslag.</p>}
      {months.length > 0 && <span className="muted small">Turregister: {months.map(monthLabel).join(', ')}</span>}
      <label className={`button wide ${months.length ? '' : 'primary'}`}>
        {busy === 'upload' ? 'Läser turregistret…' : months.length ? '📄 Ladda upp ett nytt turregister' : '📄 Ladda upp turregister (PDF)'}
        <input type="file" accept="application/pdf,.pdf" hidden disabled={!!busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {msg && <span className="small">{msg}</span>}

      {hiddenShort > 0 && <span className="muted small">{hiddenShort} förslag på 1–5 min är dolda. Förseningarna sparas ändå för statistik.</span>}
      {short > 0 && <span className="muted small">{short} {short === 1 ? 'försening' : 'förseningar'} under {minMinutes} minuter räknas inte.</span>}

      {months.length > 0 && <>
        <button className="link small" disabled={!!busy} onClick={() => fetchTimes()}>{busy === 'fetch' ? 'Hämtar tågtider…' : 'Hämta tågtider nu'}</button>
        <span className="muted small">Tågtiderna hämtas automatiskt var 30:e minut. Trafikverket sparar dem bara ett dygn eller två, så turer från innan registret laddades upp får inga tider.</span>
        {past.length > 0 && <button className="link small" onClick={() => setShowTours(!showTours)}>{showTours ? 'Dölj mina turer' : `Mina turer i registret (${past.length})`}</button>}
        {showTours && <ul className="list small">
          {past.map((t) => (
            <li key={t.shift.key} className="stack">
              <span>{prettyDay(t.day)} · {t.shift.title}{t.plan && t.plan.variant !== t.shift.title ? ` (${t.plan.variant})` : ''}</span>
              {!t.plan && <span className="muted">Finns inte i registret</span>}
              {t.trains.map((x) => <span key={x.train + x.depDay} className="muted">Tåg {x.train} {x.from || ''}{x.to ? `→${x.to}` : ''} {x.dep}–{x.arr}{x.canceled ? ' · inställt' : x.delay == null ? (x.row ? ' · ingen tid än' : ' · ingen tid hämtad') : x.delay > 0 ? ` · ${x.delay} min sent` : ' · i tid'}{x.row?.reason ? ` · ${x.row.reason}` : ''}</span>)}
            </li>
          ))}
        </ul>}
      </>}
    </div>
  )
}
