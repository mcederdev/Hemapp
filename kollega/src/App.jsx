import { useEffect, useMemo, useState } from 'react'
import { monthlyTotals, obRates, fmtH, tourKey, shiftOb, isLayover, obPay, SHORT_OT_MIN, otMinutes } from './lib/overtime.js'
import { regsByMonth, shiftTours, trainSuggestions, autoLayovers, suggestionNote } from './lib/trainOvertime.js'
import { KIND_LABEL, tourTrains } from './lib/turregister.js'
import { eventsFromIcs, guessPrefix, pickShifts, ymdLocal, monthName } from './lib/shifts.js'
import Admin from './Admin.jsx'

// Allt sparas bara här i telefonen (localStorage). Servern får koden, månader och tågnummer, aldrig schemat.
const KEY = 'otob:v1'
export const API = 'https://bavlvzgtdjhibhqgtkww.supabase.co/functions/v1/kollega'
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
const DEFAULTS = { kod: '', salary: '', minMinutes: 0, hideShort: false, prefix: '', manual: [], dismissed: [], reasons: {}, rates: null, events: [] }

const kr = (n) => `${Math.round(n).toLocaleString('sv-SE')} kr`
const hm = (d) => d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })
const dayLabel = (d) => d.toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' })
const h = (mins) => (mins ? fmtH(mins) : '0 min')

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(data.error || `Fel ${r.status}`), { status: r.status })
  return data
}

export default function App() {
  if (new URLSearchParams(location.search).has('admin')) return <Admin />
  return <Calculator />
}

function Calculator() {
  const [st, setSt] = useState(() => {
    const s = { ...DEFAULTS, ...load() }
    s.events = (s.events || []).map((e) => ({ ...e, start: new Date(e.start), end: new Date(e.end) }))
    return s
  })
  const set = (patch) => setSt((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }))
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(st)) }, [st])

  const [regs, setRegs] = useState({})
  const [trainRows, setTrainRows] = useState([])
  const [net, setNet] = useState({ state: 'idle', msg: '' })
  const [month, setMonth] = useState(null)
  const [fileMsg, setFileMsg] = useState('')

  const months = useMemo(() => [...new Set(st.events.map((e) => ymdLocal(e.start).slice(0, 7)))].sort(), [st.events])

  // Turregister för månaderna i schemat
  useEffect(() => {
    if (!st.kod || !months.length) return
    let stop = false
    setNet({ state: 'loading', msg: 'Hämtar turregister …' })
    post(API, { action: 'registers', kod: st.kod, months })
      .then((d) => { if (!stop) { setRegs(regsByMonth(Object.values(d.registers || {}))); setNet({ state: 'ok', msg: '' }) } })
      .catch((e) => !stop && setNet({ state: 'error', msg: e.status === 401 ? 'Koden stämmer inte. Fråga den som gav dig länken.' : `Kunde inte hämta turregistret (${e.message}). OB räknas ändå.` }))
    return () => { stop = true }
  }, [st.kod, months.join()])

  const shifts = useMemo(() => pickShifts(st.events, st.prefix, regs), [st.events, st.prefix, regs])
  const baseTours = useMemo(() => shiftTours(shifts, regs, []), [shifts, regs])

  // Tågtider för tågen i passen
  const trainKeys = useMemo(() => [...new Set(baseTours.flatMap((t) => tourTrains(t.plan).map((x) => `${x.train}|${x.depDay}|${x.dep}|${x.arr}`)))], [baseTours])
  useEffect(() => {
    if (!st.kod || !trainKeys.length) return
    let stop = false
    post(API, { action: 'trains', kod: st.kod, keys: trainKeys }).then((d) => !stop && setTrainRows(d.rows || [])).catch(() => {})
    return () => { stop = true }
  }, [st.kod, trainKeys.join()])

  const tourList = useMemo(() => shiftTours(shifts, regs, trainRows), [shifts, regs, trainRows])
  const suggestions = useMemo(() => trainSuggestions(tourList, st.manual, st.dismissed), [tourList, st.manual, st.dismissed])
  const otRows = useMemo(() => [
    ...suggestions.map((x) => ({ id: x.key, auto: true, starts_at: x.start.toISOString(), ends_at: x.end.toISOString(), free_day: false, kvarts_min: x.kvartsMin || 0, kind: KIND_LABEL[x.kind] || x.kind, reason: st.reasons?.[x.key] ?? x.reason ?? '', note: suggestionNote(x, st.reasons?.[x.key] ?? x.reason) })),
    ...st.manual
  ], [suggestions, st.manual, st.reasons])
  const layovers = useMemo(() => autoLayovers(tourList, tourKey), [tourList])
  const rateOf = useMemo(() => (st.rates ? () => st.rates : obRates), [st.rates])
  const salary = { salary: Number(st.salary) || 0, div_day: 94, div_other: 72 }
  const totals = useMemo(() => monthlyTotals(shifts, otRows, salary, st.minMinutes, layovers, rateOf), [shifts, otRows, st.salary, st.minMinutes, layovers, rateOf])

  const cur = month && months.includes(month) ? month : defaultMonth(months)

  async function onFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    const text = await f.text()
    const events = eventsFromIcs(text)
    if (!events.length) { setFileMsg('Hittade inga pass med tider i filen. Är det en .ics-fil?'); return }
    const prefix = st.prefix || guessPrefix(events)
    set({ events, prefix })
    setMonth(null)
    setFileMsg(`${events.length} pass inlästa, ${dayLabel(events[0].start)} – ${dayLabel(events[events.length - 1].start)}`)
    e.target.value = ''
  }

  const hasSchedule = st.events.length > 0

  return (
    <main>
      <header>
        <h1>Övertid & OB</h1>
        <p className="muted">Läs in ditt schema och se OB och övertid per månad. Det är en uppskattning, inte ett lönebesked.</p>
      </header>

      {!st.kod && <CodeCard onSave={(kod) => set({ kod })} />}

      <section className="card">
        <h2>Ditt schema</h2>
        <label className="big-btn">
          {hasSchedule ? 'Läs in ett nytt schema' : 'Välj schemafil (.ics)'}
          <input type="file" accept=".ics,text/calendar" onChange={onFile} hidden />
        </label>
        {fileMsg && <p className="note">{fileMsg}</p>}
        {hasSchedule && (
          <label className="row">
            <span>Jobbpass börjar med</span>
            <input value={st.prefix} onChange={(e) => set({ prefix: e.target.value })} placeholder="t.ex. M1L" className="short" />
          </label>
        )}
        {hasSchedule && <p className="muted small">{shifts.length} av {st.events.length} pass räknas som jobbpass.</p>}
        {net.msg && <p className={net.state === 'error' ? 'warn' : 'muted small'}>{net.msg}</p>}
      </section>

      {hasSchedule && months.length > 0 && (
        <>
          <nav className="chips" aria-label="Månad">
            {months.map((m) => <button key={m} className={m === cur ? 'chip on' : 'chip'} onClick={() => setMonth(m)}>{monthName(m)}</button>)}
          </nav>
          <MonthView key={cur} month={cur} t={totals[cur]} st={st} set={set} regs={regs} tourList={tourList} otRows={otRows} layovers={layovers} rateOf={rateOf} />
        </>
      )}

      <Settings st={st} set={set} />

      <footer className="muted small">
        <p>Schemat sparas bara i din telefon. Till servern skickas bara koden, vilka månader det gäller och tågnummer med datum, för att hämta turregistret och tågens verkliga tider.</p>
        <p>Reglerna följer ett visst avtal (OB enligt § 10, övertid vardag 06–20 lön/94, annars lön/72). Stäm av mot din lönespec.</p>
      </footer>
    </main>
  )
}

const defaultMonth = (months) => {
  const now = ymdLocal(new Date()).slice(0, 7)
  return [...months].reverse().find((m) => m <= now) || months[0]
}

function CodeCard({ onSave }) {
  const [v, setV] = useState('')
  return (
    <section className="card accent">
      <h2>Kod från kollega</h2>
      <p className="muted small">Med koden hämtas månadens turregister och tågens förseningar, så att övertid räknas automatiskt. Utan kod räknas bara OB.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v.trim()) }}>
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Kod" autoComplete="off" />
        <button className="btn">Spara</button>
      </form>
    </section>
  )
}

function MonthView({ month, t, st, set, regs, tourList, otRows, layovers, rateOf }) {
  const [showShifts, setShowShifts] = useState(false)
  const [adding, setAdding] = useState(false)
  if (!t) return <section className="card"><p className="muted">Inga jobbpass den här månaden.</p></section>
  const inMonth = (iso) => ymdLocal(new Date(iso)).slice(0, 7) === month
  const rows = otRows.filter((o) => inMonth(o.starts_at)).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))
  const visible = st.hideShort ? rows.filter((o) => otMinutes(o) >= SHORT_OT_MIN) : rows
  const otMin = t.otDay + t.otOther - (st.hideShort ? t.otShortMin : 0)
  const otPay = t.ot - (st.hideShort ? t.otShort : 0)
  const monthTours = tourList.filter((x) => x.day.slice(0, 7) === month)
  const noReg = st.kod && !regs[month]
  const unmatched = regs[month] ? monthTours.filter((x) => !x.plan).map((x) => x.shift.title) : []
  const waiting = monthTours.flatMap((x) => x.trains).filter((x) => !x.row?.act_arr && !x.canceled && x.arrDay < ymdLocal(new Date())).length
  const missing = t.missing ? [...t.missing].filter((title) => !Object.keys(layovers).some((k) => k.endsWith(' ' + title) && k.startsWith(month))) : []
  const skip = otRows.map((o) => [new Date(o.starts_at), new Date(o.ends_at)])

  return (
    <>
      <section className="card">
        <h2>OB i {monthName(month)}</h2>
        <p className="big">{kr(t.ob)}</p>
        <dl className="grid">
          <dt>Enkel</dt><dd>{h(t.enkel)}</dd>
          <dt>Kvalificerad</dt><dd>{h(t.kval)}</dd>
          <dt>Storhelg</dt><dd>{h(t.storhelg)}</dd>
        </dl>
        <p className="muted small">{t.shifts} jobbpass. Tid som är övertid ger ingen OB.</p>
        {missing.length > 0 && <p className="warn">Överliggning utan tider ({missing.join(', ')}): vilan räknas 22–06.</p>}
        <button className="link" onClick={() => setShowShifts(!showShifts)}>{showShifts ? 'Dölj passen' : 'Visa passen'}</button>
        {showShifts && (
          <ul className="list">
            {monthTours.map((x) => {
              const sh = x.shift
              const sp = shiftOb(sh.start, sh.end, skip.filter(([a, b]) => a < sh.end && b > sh.start), isLayover(sh.start, sh.end) ? layovers[tourKey(sh.start, sh.title)] || null : undefined)
              return <li key={+sh.start}><span><b>{sh.title}</b> {dayLabel(sh.start)} {hm(sh.start)}–{hm(sh.end)}</span><span>{kr(obPay(sp, rateOf(x.day)))}</span></li>
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Övertid i {monthName(month)}</h2>
        <p className="big">{h(otMin)}{salary(st) ? <span className="muted"> · {kr(otPay)}</span> : null}</p>
        <dl className="grid">
          <dt>Vardag 06–20</dt><dd>{h(t.otDay - (st.hideShort ? t.otShortDay : 0))}</dd>
          <dt>Annan tid</dt><dd>{h(t.otOther - (st.hideShort ? t.otShortOther : 0))}</dd>
        </dl>
        {!salary(st) && <p className="muted small">Fyll i månadslön under Inställningar för att se beloppet.</p>}
        {st.hideShort && t.otShortCount > 0 && <p className="muted small">{t.otShortCount} korta (1–5 min, {h(t.otShortMin)}) är dolda men räknas om du slår av reglaget.</p>}
        {!st.kod && <p className="muted small">Ange en kod för att få övertid från tågförseningar.</p>}
        {noReg && <p className="warn">Turregistret för {monthName(month)} finns inte än, så förseningar kan inte räknas.</p>}
        {unmatched.length > 0 && <p className="muted small">Finns inte i turregistret: {[...new Set(unmatched)].join(', ')}.</p>}
        {waiting > 0 && <p className="muted small">{waiting} tåg saknar verkliga tider än.</p>}
        <ul className="list">
          {visible.map((o) => (
            <li key={o.id}>
              <span>
                <b>{dayLabel(new Date(o.starts_at))} {hm(new Date(o.starts_at))}–{hm(new Date(o.ends_at))}</b> {h(otMinutes(o))}
                {o.auto && <span className="muted small block">{o.kind}</span>}
                {o.auto && (
                  <input className="reason" value={o.reason} placeholder="Orsak, t.ex. signalfel i Lund" aria-label="Orsak"
                    onChange={(e) => { const v = e.target.value; set((s) => ({ reasons: { ...s.reasons, [o.id]: v } })) }} />
                )}
                {o.note && <CopyNote text={o.note} />}
              </span>
              <button className="x" aria-label={o.auto ? 'Räkna inte' : 'Ta bort'} title={o.auto ? 'Räkna inte' : 'Ta bort'}
                onClick={() => o.auto ? set((s) => ({ dismissed: [...s.dismissed, o.id] })) : set((s) => ({ manual: s.manual.filter((m) => m.id !== o.id) }))}>×</button>
            </li>
          ))}
        </ul>
        {st.dismissed.some((k) => k.startsWith(month)) && <button className="link" onClick={() => set((s) => ({ dismissed: s.dismissed.filter((k) => !k.startsWith(month)) }))}>Visa bortvalda förseningar igen</button>}
        {adding ? <AddOvertime month={month} onDone={(row) => { if (row) set((s) => ({ manual: [...s.manual, row] })); setAdding(false) }} /> : <button className="btn ghost" onClick={() => setAdding(true)}>+ Lägg till övertid</button>}
      </section>
    </>
  )
}

const salary = (st) => Number(st.salary) > 0

// Motiveringen att klistra in i IVU, t.ex. "Tåg 545 försenat 4 min, signalfel i Lund". Kopiera ger en kort bekräftelse.
function CopyNote({ text }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200) } catch { /* inget urklipp */ }
  }
  return (
    <span className="note-row">
      <span className="small">{text}</span>
      <button type="button" className={done ? 'copy done' : 'copy'} onClick={copy}>{done ? '✓ Kopierat' : 'Kopiera'}</button>
    </span>
  )
}

function AddOvertime({ month, onDone }) {
  const today = ymdLocal(new Date())
  const [v, setV] = useState({ day: today.startsWith(month) ? today : `${month}-01`, from: '', to: '', free: false, note: '' })
  const submit = (e) => {
    e.preventDefault()
    if (!v.from || !v.to) return
    const s = new Date(`${v.day}T${v.from}`), en = new Date(`${v.day}T${v.to}`)
    if (en <= s) en.setDate(en.getDate() + 1)
    onDone({ id: `m${Date.now()}`, starts_at: s.toISOString(), ends_at: en.toISOString(), free_day: v.free, note: v.note.trim() })
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label className="row"><span>Dag</span><input type="date" value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} /></label>
      <label className="row"><span>Från</span><input type="time" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} required /></label>
      <label className="row"><span>Till</span><input type="time" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} required /></label>
      <label className="row"><span>Arbetsfri dag (räknas som annan tid)</span><input type="checkbox" checked={v.free} onChange={(e) => setV({ ...v, free: e.target.checked })} /></label>
      <label className="row"><span>Orsak</span><input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="t.ex. tåg 545 försenat 4 min, signalfel" /></label>
      <div className="row"><button className="btn">Lägg till</button><button type="button" className="btn ghost" onClick={() => onDone(null)}>Avbryt</button></div>
    </form>
  )
}

function Settings({ st, set }) {
  const r = st.rates || obRates(ymdLocal(new Date()))
  const setRate = (k, val) => set({ rates: { ...r, [k]: Number(String(val).replace(',', '.')) || 0 } })
  return (
    <details className="card">
      <summary><h2>Inställningar</h2></summary>
      <div className="stack">
        <label className="row"><span>Månadslön (för övertidsbeloppet)</span><input inputMode="numeric" value={st.salary} onChange={(e) => set({ salary: e.target.value.replace(/\D/g, '') })} placeholder="kr" className="short" /></label>
        <label className="row"><span>Övertid räknas från</span>
          <select value={st.minMinutes} onChange={(e) => set({ minMinutes: Number(e.target.value) })}>
            <option value={0}>första minuten</option>
            <option value={15}>15 minuter i följd</option>
          </select>
        </label>
        <label className="row"><span>Dölj övertid under {SHORT_OT_MIN} min (räknas ändå om du slår av)</span><input type="checkbox" checked={st.hideShort} onChange={(e) => set({ hideShort: e.target.checked })} /></label>
        <p className="muted small">OB per timme (semestertillägg ingår). {st.rates ? 'Egna belopp.' : 'Avtalets belopp.'}</p>
        <label className="row"><span>Enkel</span><input inputMode="decimal" value={r.enkel} onChange={(e) => setRate('enkel', e.target.value)} className="short" /></label>
        <label className="row"><span>Kvalificerad</span><input inputMode="decimal" value={r.kval} onChange={(e) => setRate('kval', e.target.value)} className="short" /></label>
        <label className="row"><span>Storhelg</span><input inputMode="decimal" value={r.storhelg} onChange={(e) => setRate('storhelg', e.target.value)} className="short" /></label>
        {st.rates && <button className="link" onClick={() => set({ rates: null })}>Använd avtalets belopp</button>}
        {st.kod && <button className="link" onClick={() => set({ kod: '' })}>Byt kod</button>}
        <button className="link danger" onClick={() => { if (confirm('Ta bort schema och inställningar från telefonen?')) { localStorage.removeItem(KEY); location.reload() } }}>Rensa allt</button>
      </div>
    </details>
  )
}
