import { useState } from 'react'
import { supabase } from '../supabase'
import { prettyDay, monthName } from '../lib/dates'
import { splitOvertime, overtimePay, fmtH } from '../lib/overtime'
import { KIND_LABEL } from '../lib/turregister'
import { alertError } from '../lib/errors'
import { confirmSaved } from '../lib/motion'

const hm = (d) => d.toTimeString().slice(0, 5)
const kr = (n) => Math.round(n).toLocaleString('sv-SE') + ' kr'
const monthLabel = (m) => { const s = monthName(m + '-01'); return s[0].toUpperCase() + s.slice(1) }

// Ekonomi → Övertid: turregistret och övertid av försenade tåg.
// tours och suggestions räknas i Overtime.jsx (de behövs också för OB per månad).
export default function TrainOvertime({ me, householdId, regRows, reloadRegs, tours, suggestions, ot, s, minMinutes, reloadTrains }) {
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
      setMsg(`${monthLabel(res.month)}: ${res.count} turer inlästa${res.checked === res.count ? ', alla stämmer med registrets summor' : `, ${res.count - res.checked} stämmer inte med summorna och kan vara fel`}.`)
      fetchTimes(res.month)
    } catch (e) { alertError(e) } finally { setBusy(null) }
  }

  // Hämtar verkliga tider nu i stället för att vänta på nästa automatiska hämtning
  const fetchTimes = async (month) => {
    setBusy('fetch')
    const today = new Date().toISOString().slice(0, 10)
    const from = month ? `${month}-01` : new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)
    const { data, error } = await supabase.functions.invoke('train-times', { body: { from: from > today ? today : from, to: today } })
    setBusy(null)
    if (error) { setMsg('Kunde inte hämta tågtider just nu. De hämtas automatiskt var 30:e minut.'); return }
    reloadTrains()
    if (data?.legs === 0) setMsg('Inga tåg att hämta för perioden.')
    else setMsg(`Hämtade ${data?.fetched ?? 0} tåg, ${data?.arrived ?? 0} har kommit fram.`)
  }

  const add = async (x) => {
    const note = `Tåg ${x.train} ${x.delay} min sent · ${KIND_LABEL[x.kind] || x.kind}`
    if (await ot.insert({ member_id: me.id, day: x.day, starts_at: x.start.toISOString(), ends_at: x.end.toISOString(), note })) confirmSaved('Övertid tillagd')
  }
  const dismiss = async (x) => {
    const row = regRows.find((r) => r.month === x.day.slice(0, 7))
    if (!row) return
    const { error } = await supabase.from('tour_registers').update({ dismissed: [...(row.dismissed || []), x.key] }).eq('member_id', me.id).eq('month', row.month)
    if (error) alertError(error); else reloadRegs()
  }

  const counted = suggestions.filter((x) => x.minutes >= minMinutes)
  const short = suggestions.length - counted.length
  const past = tours.filter((t) => t.hasRegister && t.shift.start <= new Date()).sort((a, b) => b.shift.start - a.shift.start)

  return (
    <div className="card stack mt train-ot">
      <strong>🚆 Övertid från tågdata</strong>
      {!months.length && <p className="muted small">Ladda upp månadens turregister från SJ. Dina pass kopplas till turerna, och tågens verkliga tider hämtas från Trafikverket så att förseningar blir övertidsförslag.</p>}
      {months.length > 0 && <span className="muted small">Turregister: {months.map(monthLabel).join(', ')}</span>}
      <label className={`button wide ${months.length ? '' : 'primary'}`}>
        {busy === 'upload' ? 'Läser turregistret…' : months.length ? '📄 Ladda upp ett nytt turregister' : '📄 Ladda upp turregister (PDF)'}
        <input type="file" accept="application/pdf,.pdf" hidden disabled={!!busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {msg && <span className="small">{msg}</span>}

      {counted.length > 0 && <ul className="list">
        {counted.map((x) => {
          const sp = splitOvertime(x.start, x.end, { minMinutes })
          return (
            <li key={x.key} className="stack">
              <span>{prettyDay(x.day)} · tåg {x.train} kom {x.delay} min sent</span>
              <span className="muted small">{hm(x.start)}–{hm(x.end)} {KIND_LABEL[x.kind] || x.kind} · {fmtH(x.minutes)}{s?.salary ? ` ≈ ${kr(overtimePay(sp, s))}` : ''}</span>
              {x.kind.includes('kvartstid') && <span className="muted small">Kvartstid är redan betald med en fjärdedel. Stäm av mot lönebeskedet hur den räknas.</span>}
              <div className="row"><button className="primary" onClick={() => add(x)}>Lägg till</button><button onClick={() => dismiss(x)}>Nej</button></div>
            </li>
          )
        })}
      </ul>}
      {months.length > 0 && !counted.length && <span className="muted small">Inga förseningar som ger övertid just nu.</span>}
      {short > 0 && <span className="muted small">{short} {short === 1 ? 'försening' : 'förseningar'} under {minMinutes} minuter räknas inte.</span>}

      {months.length > 0 && <>
        <button className="link small" disabled={!!busy} onClick={() => fetchTimes()}>{busy === 'fetch' ? 'Hämtar tågtider…' : 'Hämta tågtider nu'}</button>
        <span className="muted small">Tågtiderna hämtas annars automatiskt var 30:e minut. Trafikverket sparar dem bara en kort tid.</span>
        {past.length > 0 && <button className="link small" onClick={() => setShowTours(!showTours)}>{showTours ? 'Dölj mina turer' : `Mina turer i registret (${past.length})`}</button>}
        {showTours && <ul className="list small">
          {past.map((t) => (
            <li key={t.shift.key} className="stack">
              <span>{prettyDay(t.day)} · {t.shift.title}{t.plan && t.plan.variant !== t.shift.title ? ` (${t.plan.variant})` : ''}</span>
              {!t.plan && <span className="muted">Finns inte i registret</span>}
              {t.trains.map((x) => <span key={x.train + x.depDay} className="muted">Tåg {x.train} {x.from || ''}{x.to ? `→${x.to}` : ''} {x.dep}–{x.arr}{x.canceled ? ' · inställt' : x.delay == null ? ' · ingen tid än' : x.delay > 0 ? ` · ${x.delay} min sent` : ' · i tid'}</span>)}
            </li>
          ))}
        </ul>}
      </>}
    </div>
  )
}
