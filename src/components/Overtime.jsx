import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useTable } from '../useTable'
import { today, prettyDay, monthName } from '../lib/dates'
import { expandEvents } from '../lib/events'
import { guessCategory } from '../lib/categories'
import { splitOvertime, overtimePay, rates, fmtH, reportDay, shiftOb, isLayover, tourKey, obPay, monthlyTotals, obRates, obRateKnown, isShortOt, hours2 } from '../lib/overtime'
import { alertError } from '../lib/errors'
import { confirmSaved } from '../lib/motion'
import Sheet, { Fab } from './Sheet'
import Expand from './Expand'
import TrainRegister, { TrainSuggestions, countedSuggestions } from './TrainOvertime'
import { regsByMonth, shiftTours, trainSuggestions, autoLayovers } from '../lib/trainOvertime'

const kr = (n) => Math.round(n).toLocaleString('sv-SE') + ' kr'
const krx = (n) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr'
const hm = (iso) => new Date(iso).toTimeString().slice(0, 5)
const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const minOf = (s) => (s?.min_minutes ?? 15)
// Reglaget "Dölj 1–5 min" sparas per enhet. Det ändrar bara vad som visas, inget tas bort.
const HIDE_KEY = 'hemapp_hide_short_ot'
const readHide = () => { try { return localStorage.getItem(HIDE_KEY) === '1' } catch { return false } }
const split = (r, s) => splitOvertime(new Date(r.starts_at), new Date(r.ends_at), { freeDay: r.free_day, minMinutes: minOf(s), kvartsMin: r.kvarts_min })
// Från- och tilltid samma dag, tilltid före fråntid = över midnatt
export function toRange(day, from, to) {
  const s = new Date(`${day}T${from}`), e = new Date(`${day}T${to}`)
  if (e <= s) e.setDate(e.getDate() + 1)
  return [s, e]
}
// Orapporterad övertid: open = redan gjord, ahead = ligger framåt i tiden
export function splitReport(rows, now = new Date()) {
  const list = rows.filter((r) => !r.reported_at).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))
  return { open: list.filter((r) => new Date(r.ends_at) <= now), ahead: list.filter((r) => new Date(r.ends_at) > now) }
}
export function useOvertimeSettings(householdId, me) {
  const t = useTable('overtime_settings', householdId)
  const s = t.rows.find((r) => r.member_id === me.id)
  const save = async (v) => { const { error } = await supabase.from('overtime_settings').upsert({ member_id: me.id, household_id: householdId, ...v }); if (error) alertError(error); t.reload(); return !error }
  return { s, save, loading: t.loading }
}

// Ekonomi → Övertid: allt som ska rapporteras, kalkylator och lön. Syns bara för den inloggade.
export default function Overtime({ householdId, me, household }) {
  const ot = useTable('overtime', householdId, 'starts_at')
  const { s, save, loading } = useOvertimeSettings(householdId, me)
  const [salary, setSalary] = useState('')
  const [editSalary, setEditSalary] = useState(false)
  const [form, setForm] = useState(null)
  const [showOpen, setShowOpen] = useState(false)
  const [hideShort, setHideShort] = useState(readHide)
  const toggleShort = (v) => { setHideShort(v); try { localStorage.setItem(HIDE_KEY, v ? '1' : '0') } catch { /* privat läge */ } }
  const vis = (list) => (hideShort ? list.filter((r) => !isShortOt(r)) : list)
  const t = today()
  const mine = ot.rows.filter((r) => r.member_id === me.id)
  const byStart = (a, b) => new Date(a.starts_at) - new Date(b.starts_at)
  // Bara övertid som är gjord går att rapportera. Planerade extrapass visas för sig tills de är klara.
  const { open, ahead } = splitReport(mine)
  const done = mine.filter((r) => r.reported_at).sort((a, b) => byStart(b, a))
  const sum = (list) => list.reduce((a, r) => { const x = split(r, s); return { day: a.day + x.day, other: a.other + x.other, pay: a.pay + overtimePay(x, s) } }, { day: 0, other: 0, pay: 0 })
  const shortOpen = open.filter(isShortOt)
  const tot = sum(vis(open))
  const totShort = sum(shortOpen)
  const r = rates(s)
  const report = async () => {
    if (!confirm('Har du lagt in övertiden i arbetsgivarens system?')) return
    const at = new Date().toISOString()
    for (const x of open) await ot.update(x.id, { reported_at: at })
    confirmSaved('Rapporterad')
  }
  const editRow = (x) => setForm({ id: x.id, day: localDay(x.starts_at), from: hm(x.starts_at), to: hm(x.ends_at), free: x.free_day, note: x.note || '', kvarts: x.kvarts_min || '', reported: !!x.reported_at })
  const unreport = async () => { if (await ot.update(form.id, { reported_at: null })) { setForm(null); confirmSaved('Ligger under Att rapportera igen') } }
  const saveForm = async (e) => {
    e.preventDefault()
    const [st, en] = toRange(form.day, form.from, form.to)
    const v = { member_id: me.id, day: form.day, starts_at: st.toISOString(), ends_at: en.toISOString(), free_day: form.free, note: form.note || null, kvarts_min: Number(form.kvarts) || 0 }
    if (form.id ? await ot.update(form.id, v) : await ot.insert(v)) setForm(null)
  }
  const preview = form?.from && form?.to ? (() => { const [st, en] = toRange(form.day, form.from, form.to); return splitOvertime(st, en, { freeDay: form.free, minMinutes: minOf(s), kvartsMin: Number(form.kvarts) || 0 }) })() : null
  const rd = reportDay(t)

  // Jobbpass ur schemat (mina, med tid, kategori jobb) från ett år bakåt till nästa månads slut
  const events = useTable('events', householdId, 'starts_at')
  const rules = household?.category_rules || []
  // Räknas bara om när schemat, övertiden eller inställningarna ändras, inte för varje tangent i ett formulär
  const shifts = useMemo(() => {
    const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 1
    const from = new Date(y - 1, m, 1), to = new Date(y, m + 2, 1)
    const jobs = events.rows.filter((e) => e.member_id === me.id && !e.all_day && (e.category || guessCategory(e.title, rules)) === 'jobb')
    return expandEvents(jobs, from, to).filter((o) => o.start >= from)
  }, [events.rows, household?.category_rules, me.id, t])
  // Turregistret från SJ och tågens verkliga tider (fylls av servern från Trafikverket)
  const regT = useTable('tour_registers', householdId, 'uploaded_at')
  const trainT = useTable('train_times', householdId, 'fetched_at')
  const regRows = regT.rows.filter((r) => r.member_id === me.id)
  const regs = useMemo(() => regsByMonth(regRows), [regT.rows, me.id])
  const tourList = useMemo(() => shiftTours(shifts, regs, trainT.rows.filter((r) => r.member_id === me.id)), [shifts, regs, trainT.rows, me.id])
  const dismissed = regRows.flatMap((r) => r.dismissed || [])
  const allSuggestions = useMemo(() => trainSuggestions(tourList, mine, dismissed), [tourList, ot.rows, dismissed.join()])
  const suggestions = vis(allSuggestions)
  // Överliggningstider: det du fyllt i själv går före det som står i turregistret
  const manualTours = s?.tours || {}
  const tours = useMemo(() => ({ ...autoLayovers(tourList, tourKey), ...manualTours }), [tourList, s])
  const months = useMemo(() => monthlyTotals(shifts, mine, s, minOf(s), tours), [shifts, ot.rows, s, tours])
  // Överliggningar i schemat som saknar turtider, de närmaste först
  const missing = [...new Set(shifts.filter((o) => isLayover(o.start, o.end) && !tours[tourKey(o.start, o.title)]).map((o) => tourKey(o.start, o.title)))].sort().reverse() // senaste månaden först, den turlistan ligger närmast till hands
  const [tourForm, setTourForm] = useState(null)
  // Fyll i flera överliggningar i rad: när en är sparad öppnas nästa på samma plats
  const nextTour = () => { const rest = missing.filter((x) => x !== tourForm.name); return tourForm.queue && rest[0] ? { name: rest[0], end1: '', start2: '', queue: true, n: tourForm.n + 1, of: tourForm.of } : null }
  const monthKeys = Object.keys(months).sort().reverse()
  const nowKey = t.slice(0, 7), nowMonth = months[nowKey]

  if (loading && !s) return <section><h2>Övertid</h2><p className="muted">Laddar…</p></section>
  if (!s?.salary || editSalary) {
    return (
      <section>
        <h2>Övertid</h2>
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); const n = Number(String(salary || s?.salary || '').replace(/\D/g, '')); if (n) { save({ salary: n }); setEditSalary(false) } }}>
          <p>Fyll i din fasta kontanta månadslön (uppräknad till heltid). Den syns bara för dig.</p>
          <input inputMode="numeric" placeholder="T.ex. 43 670" defaultValue={s?.salary || ''} onChange={(e) => setSalary(e.target.value)} autoFocus />
          <button className="primary">Spara</button>
        </form>
      </section>
    )
  }
  // Det som väntar på Magnus: tågförslag, överliggningar utan tider och övertid att rapportera
  const todoTrains = countedSuggestions(suggestions, minOf(s))
  const todoCount = todoTrains.length + (missing.length ? 1 : 0) + (open.length ? 1 : 0)
  const shown = (m) => m.ot - (hideShort ? m.otShort : 0)
  const lastPaid = monthKeys.find((k) => k < nowKey)
  const regMonths = regRows.map((r) => r.month).sort().reverse()
  const visAhead = vis(ahead)
  return (
    <section className="ot-page">
      <h2>Övertid</h2>
      {nowMonth && (
        <div className="card stack ot-hero">
          <span className="muted small">{cap(monthOnly(nowKey))} hittills + planerat</span>
          <strong className="big-num">{nowMonth.missing ? '≈ ' : ''}{kr(nowMonth.ob + shown(nowMonth))}</strong>
          <span className="muted small">OB {kr(nowMonth.ob)} · övertid {kr(shown(nowMonth))}</span>
        </div>
      )}

      <h3 className="ot-todo-h">Att göra{todoCount ? <span className="muted"> · {todoCount}</span> : ''}</h3>
      {todoCount === 0 && <p className="muted small quiet-line">✓ Inget att göra just nu. Tryck på ett jobbpass i kalendern för att fylla i övertid, eller på plusknappen.</p>}
      <TrainSuggestions me={me} regRows={regRows} reloadRegs={regT.reload} suggestions={suggestions} ot={ot} s={s} minMinutes={minOf(s)} />
      {missing.length > 0 && (
        <button className="card todo-card todo-row" onClick={() => setTourForm({ name: missing[0], end1: '', start2: '', queue: true, n: 1, of: missing.length })}>
          <span>{missing.length} {missing.length === 1 ? 'överliggning saknar' : 'överliggningar saknar'} tider</span><span className="link nowrap">Fyll i</span>
        </button>
      )}
      {open.length > 0 && (
        <div className="card stack todo-card ot-sum">
          <button className="todo-row plain" onClick={() => setShowOpen(!showOpen)} aria-expanded={showOpen}>
            <span>Rapportera {vis(open).length} pass</span><strong className="nowrap">{kr(tot.pay)}</strong>
          </button>
          <span className="muted small">{fmtH(tot.day + tot.other)}{tot.other && tot.day ? ` · varav annan tid ${fmtH(tot.other)}` : tot.other ? ' annan tid' : ''} · senast {prettyDay(rd).replace(/\.$/, '')} · <button className="link small" onClick={() => setShowOpen(!showOpen)}>{showOpen ? 'dölj passen' : 'visa passen'}</button></span>
          {shortOpen.length > 0 && <span className="muted small">{hideShort ? `Med 1–5 min: ${kr(tot.pay + totShort.pay)} · ${shortOpen.length} dolda` : `Varav 1–5 min: ${kr(totShort.pay)} · ${shortOpen.length} st`}</span>}
          {showOpen && <ul className="list">{vis(open).map((x) => <Row key={x.id} x={x} s={s} onOpen={() => editRow(x)} />)}</ul>}
          <button className="primary" onClick={report}>✓ Inlagt i arbetsgivarens system</button>
        </div>
      )}

      <div className="ot-more">
        <Expand title="Per månad" icon="chart" summary={lastPaid ? `${monthOnly(lastPaid)} ${kr(months[lastPaid].ob + shown(months[lastPaid]))}` : ''}>
          {missing.length > 0 && <p className="muted small">≈ betyder att en överliggning saknar tider. Tills dess räknas vilan som 22–06.</p>}
          {monthKeys.length === 0 && <p className="muted small">Inga jobbpass i kalendern än. Pass som har kategorin Jobb räknas in automatiskt.</p>}
          <ul className="list ob-months">
            {monthKeys.map((k) => <MonthRow key={k} k={k} x={months[k]} hideShort={hideShort} now={nowKey} paid={s.paid?.[k]} onPaid={'paid' in s ? (v) => save({ paid: { ...(s.paid || {}), [k]: v } }) : null} defaultOpen={k === lastPaid} />)}
          </ul>
          <p className="muted small">OB räknas från dina schemalagda jobbpass. Tid som ligger som övertid ger ingen OB. På överliggningar ger varken obetald vila eller kvartstid OB.</p>
        </Expand>
        {visAhead.length > 0 && <Expand title="Planerad övertid" icon="calendar" summary={`${visAhead.length} pass`}>
          <p className="muted small">Rapporteras när den är gjord.</p>
          <ul className="list">{visAhead.map((x) => <Row key={x.id} x={x} s={s} onOpen={() => editRow(x)} />)}</ul>
        </Expand>}
        <Expand title="Turregister och tågtider" icon="repeat" summary={regMonths.length ? monthOnly(regMonths[0]) : 'Inget uppladdat'}>
          <TrainRegister me={me} householdId={householdId} regRows={regRows} reloadRegs={regT.reload} tours={tourList} suggestions={suggestions} hiddenShort={allSuggestions.length - suggestions.length} minMinutes={minOf(s)} reloadTrains={trainT.reload} />
          {Object.keys(manualTours).length > 0 && <details className="small mt"><summary>Egna överliggningstider ({Object.keys(manualTours).length})</summary>
            <ul className="list">{Object.entries(manualTours).sort().reverse().map(([name, v]) => <li key={name} className="tap" onClick={() => setTourForm({ name, ...v })}><span>{tourLabel(name)}</span><span className="muted">slut dag 1 {v.end1} · start dag 2 {v.start2}</span></li>)}</ul>
          </details>}
        </Expand>
        {done.length > 0 && <Expand title="Rapporterad övertid" icon="check" summary={String(done.length)}>
          <ul className="list">{done.map((x) => <Row key={x.id} x={x} s={s} onOpen={() => editRow(x)} />)}</ul>
        </Expand>}
        <Expand title="Lön, satser och visning" icon="wallet" summary={kr(s.salary)}>
          <div className="stack small">
            <div className="row between"><span>Vardag 06–20</span><strong>{krx(r.day)}/h</strong></div>
            <div className="row between"><span>Annan tid, helg, ledig dag, aftnar</span><strong>{krx(r.other)}/h</strong></div>
            <p className="muted small">Lön {kr(s.salary)} / {s.div_day || 94} och / {s.div_other || 72}. Semestertillägg ingår. {minOf(s) ? 'Under 15 minuter i följd ersätts inte. ' : ''}<button className="link small" onClick={() => setEditSalary(true)}>Ändra lön</button></p>
            <p className="muted small">OB per timme från {obRates(t).from}: enkel {krx(obRates(t).enkel)}, kvalificerad {krx(obRates(t).kval)}, storhelg {krx(obRates(t).storhelg)}. Äldre månader räknas med beloppen som gällde då.</p>
            <label className="row small ot-hide-short"><input type="checkbox" checked={hideShort} onChange={(e) => toggleShort(e.target.checked)} /> Dölj övertid under 6 min (1–5 min). Den sparas och räknas ändå.</label>
          </div>
        </Expand>
      </div>

      {tourForm && <Sheet title={`Överliggning ${tourLabel(tourForm.name)}`} onClose={() => setTourForm(null)}>
        {tourForm.of > 1 && <p className="muted small">{tourForm.n} av {tourForm.of}. Nästa öppnas när du sparar.</p>}
        <TourForm key={tourForm.name} f={tourForm} setF={setTourForm} onSave={async (v) => { if (await save({ tours: { ...manualTours, [tourForm.name]: v } })) setTourForm(nextTour()) }} onRemove={manualTours[tourForm.name] ? () => { const n = { ...manualTours }; delete n[tourForm.name]; save({ tours: n }); setTourForm(null) } : null} />
      </Sheet>}
      <Fab label="Lägg till övertid" onClick={() => setForm({ day: t, from: '', to: '', free: false, note: '' })} />

      {form && (
        <Sheet title={form.id ? 'Ändra övertid' : 'Övertid'} onClose={() => setForm(null)}>
          <form className="stack" onSubmit={saveForm}>
            <label className="field"><span className="muted small">Dag</span><input type="date" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} required /></label>
            <div className="row">
              <label className="field"><span className="muted small">Från</span><input type="time" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} required /></label>
              <label className="field"><span className="muted small">Till</span><input type="time" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} required /></label>
            </div>
            <label className="field"><span className="muted small">…eller antal minuter efter Från</span>
              <input inputMode="numeric" placeholder="t.ex. 53" value={form.mins || ''} onChange={(e) => {
                const m = e.target.value.replace(/\D/g, '').slice(0, 4)
                const next = { ...form, mins: m }
                if (form.from && Number(m)) { const d = new Date(`${form.day}T${form.from}`); d.setMinutes(d.getMinutes() + Number(m)); next.to = d.toTimeString().slice(0, 5) }
                setForm(next)
              }} /></label>
            <label className="row small"><input type="checkbox" checked={form.free} onChange={(e) => setForm({ ...form, free: e.target.checked })} /> Det var en arbetsfri dag för mig (räknas som annan tid)</label>
            <label className="field"><span className="muted small">Varav i kvartstid (minuter, valfritt). Kvartstid är redan betald med ¼, så de minuterna ger övertid för ¾.</span><input inputMode="numeric" placeholder="0" value={form.kvarts || ''} onChange={(e) => setForm({ ...form, kvarts: e.target.value.replace(/\D/g, '') })} /></label>
            <input placeholder="Orsak, t.ex. tåg 545 försenat 4 min, signalfel" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            {preview && (
              <div className="card small">
                {preview.short ? <span className="muted">Under {minOf(s)} minuter ersätts inte.</span> : <>
                  {preview.day > 0 && <div className="row between"><span>Vardag 06–20: {fmtH(preview.day)}</span><span>{kr(hours2(preview.day) * r.day)}</span></div>}
                  {preview.other > 0 && <div className="row between"><span>Annan tid: {fmtH(preview.other)}</span><span>{kr(hours2(preview.other) * r.other)}</span></div>}
                  {preview.kvarts > 0 && <span className="muted">{fmtH(preview.clock)} varav {preview.kvarts} min i kvartstid, som räknas till ¾.</span>}
                  <div className="row between"><strong>Totalt {hours2(preview.total).toLocaleString('sv-SE')} h</strong><strong>{kr(overtimePay(preview, s))}</strong></div>
                </>}
              </div>
            )}
            <button className="primary">Spara</button>
            {form.reported && <button type="button" onClick={unreport}>Ångra rapporterad</button>}
            {form.id && <button type="button" className="danger" onClick={() => { ot.drop(form.id, 'Övertiden är borttagen'); setForm(null) }}>Ta bort</button>}
          </form>
        </Sheet>
      )}
    </section>
  )
}

const monthOnly = (k) => monthName(k + '-01').split(' ')[0]
const cap = (x) => x[0].toUpperCase() + x.slice(1)
// "2026-11 M1L494" → "M1L494 · november 2026"
const tourLabel = (key) => { const [m, ...t] = key.split(' '); return /^\d{4}-\d{2}$/.test(m) ? `${t.join(' ')} · ${monthName(m + '-01')}` : key }

// Tider för en överliggning: när turen slutar dag 1 och börjar igen dag 2
function TourForm({ f, setF, onSave, onRemove }) {
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ end1: f.end1, start2: f.start2 }) }}>
      <p className="muted small">Kolla i månadens turlista, tiderna gäller bara {tourLabel(f.name).split(' · ')[1] || 'den här månaden'}. Obetald vila (normalt 22–06) ger ingen OB. Kvartstiden (turslut till 22 och 06 till turstart) ger inte heller OB.</p>
      <div className="row">
        <label className="field"><span className="muted small">Turen slutar dag 1</span><input type="time" value={f.end1} onChange={(e) => setF({ ...f, end1: e.target.value })} required /></label>
        <label className="field"><span className="muted small">Turen börjar dag 2</span><input type="time" value={f.start2} onChange={(e) => setF({ ...f, start2: e.target.value })} required /></label>
      </div>
      <button className="primary">Spara</button>
      {onRemove && <button type="button" className="danger" onClick={onRemove}>Ta bort ur turregistret</button>}
    </form>
  )
}

// En månad: OB per sort och övertid. Tryck för att fälla ut på plats.
export function MonthRow({ k, x: all, hideShort, now, defaultOpen, paid, onPaid }) {
  const [open, setOpen] = useState(defaultOpen)
  // Dolda korta övertider dras bara av i det som visas. Raden "varav 1–5 min" visar dem för sig.
  const x = hideShort && all.otShortCount ? { ...all, ot: all.ot - all.otShort, otCount: all.otCount - all.otShortCount, otDay: all.otDay - all.otShortDay, otOther: all.otOther - all.otShortOther } : all
  const obMin = x.enkel + x.kval + x.storhelg
  const label = monthName(k + '-01')
  const r = obRates(k + '-01')
  const est = x.missing || !obRateKnown(k + '-01')
  return (
    <li className="tap stack" onClick={() => setOpen(!open)} aria-expanded={open}>
      <div className="row between"><strong>{label[0].toUpperCase() + label.slice(1)}{k > now ? ' · planerat' : k === now ? ' · hittills + planerat' : ''}</strong><strong className="nowrap">{est ? '≈ ' : ''}{kr(x.ob + x.ot)}</strong></div>
      {!open && <span className="muted small">OB {kr(x.ob)}{x.otCount ? ` · övertid ${kr(x.ot)}` : ''}</span>}
      {open && <div className="small ob-month">
        {['enkel', 'kval', 'storhelg'].map((t) => <div key={t} className="row between"><span>{OB_LABEL[t]}: {fmtH(x[t])}</span><span>{krx(x[t] / 60 * r[t])}</span></div>)}
        <div className="row between"><strong>OB totalt {obMin ? fmtH(obMin) : ''} · {x.shifts} pass</strong><strong>{krx(x.ob)}</strong></div>
        <div className="row between mt"><span>Övertid {x.otCount ? `${fmtH(x.otDay + x.otOther)} · ${x.otCount} st` : '–'}{x.otOther ? ` (annan tid ${fmtH(x.otOther)})` : ''}</span><span className="nowrap">{krx(x.ot)}</span></div>
        {all.otShortCount > 0 && <div className="row between muted"><span>{hideShort ? 'Dolda' : 'Varav'} 1–5 min: {fmtH(all.otShortMin)} · {all.otShortCount} st</span><span className="nowrap">{krx(all.otShort)}</span></div>}
        {!obRateKnown(k + '-01') && <p className="muted small">OB-beloppen för den här månaden är inte inlagda, så summan är uppskattad med närmaste kända belopp.</p>}
        {onPaid && k <= now && <PayCheck x={x} label={label} paid={paid} onSave={onPaid} />}
      </div>}
    </li>
  )
}

// Stäm av mot lönebeskedet: skriv in vad som betalats ut för månaden och se skillnaden
const toNum = (v) => { const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return String(v ?? '').trim() && Number.isFinite(n) ? n : null }
export const payDiff = (paid, x) => ({ ob: paid?.ob == null ? null : paid.ob - x.ob, ot: paid?.ot == null ? null : paid.ot - x.ot })
function PayCheck({ x, label, paid, onSave }) {
  const [f, setF] = useState(null)
  const d = payDiff(paid, x)
  const line = (name, v, diff) => diff != null && (
    <div className="row between"><span>{name} utbetalt {krx(v)}</span><span className={Math.abs(diff) < 1 ? 'ok' : diff < 0 ? 'error' : 'muted'}>{Math.abs(diff) < 1 ? '✓ stämmer' : `${krx(Math.abs(diff))} ${diff < 0 ? 'för lite' : 'mer än beräknat'}`}</span></div>
  )
  const put = (v) => (v == null ? '' : String(v).replace('.', ','))
  return (
    <div className="mt" onClick={(e) => e.stopPropagation()}>
      {!f && line('OB', paid?.ob, d.ob)}
      {!f && line('Övertid', paid?.ot, d.ot)}
      {!f && <button className="link small" onClick={() => setF({ ob: put(paid?.ob), ot: put(paid?.ot) })}>{paid ? 'Ändra det utbetalda' : 'Stäm av mot lönebeskedet'}</button>}
      {f && (
        <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await onSave({ ob: toNum(f.ob), ot: toNum(f.ot) })) { setF(null); confirmSaved() } }}>
          <span className="muted small">Vad står på lönebeskedet för arbetet i {label}?</span>
          <div className="row">
            <label className="field"><span className="muted small">OB (kr)</span><input inputMode="decimal" value={f.ob} onChange={(e) => setF({ ...f, ob: e.target.value })} autoFocus /></label>
            <label className="field"><span className="muted small">Övertid (kr)</span><input inputMode="decimal" value={f.ot} onChange={(e) => setF({ ...f, ot: e.target.value })} /></label>
          </div>
          <div className="row"><button className="primary">Spara</button><button type="button" onClick={() => setF(null)}>Avbryt</button></div>
        </form>
      )}
    </div>
  )
}

const OB_LABEL = { storhelg: 'Storhelg', kval: 'Kvalificerad OB', enkel: 'Enkel OB' }
function ObLines({ sp, day }) {
  const r = obRates(day)
  const kinds = ['storhelg', 'kval', 'enkel'].filter((k) => sp[k] > 0)
  if (!kinds.length) return <span className="muted">Ingen OB på det här passet.</span>
  const tot = kinds.reduce((a, k) => a + sp[k], 0)
  return <>
    {kinds.map((k) => <div key={k} className="row between"><span>{OB_LABEL[k]}: {fmtH(sp[k])}</span><span>{krx(sp[k] / 60 * r[k])}</span></div>)}
    <div className="row between"><strong>OB totalt {fmtH(tot)}</strong><strong>{krx(obPay(sp, r))}</strong></div>
  </>
}


function Row({ x, s, onOpen }) {
  const sp = split(x, s)
  return (
    <li className="tap" onClick={onOpen}>
      <span>{prettyDay(localDay(x.starts_at))} · {hm(x.starts_at)}–{hm(x.ends_at)}
        <div className="muted small">{fmtH(sp.total)}{sp.kvarts ? ` (¾ av ${sp.kvarts} min kvartstid)` : ''}{sp.other && sp.day ? ` (${fmtH(sp.other)} annan tid)` : sp.other ? ' · annan tid' : ''}{x.note ? ` · ${x.note}` : ''}{x.reported_at ? ' · ✓ rapporterad' : ''}</div></span>
      <strong>{kr(overtimePay(sp, s))}</strong>
    </li>
  )
}

// I kalendern: tryck på ett jobbpass och fyll i när du faktiskt slutade
export function EventOvertime({ occ, householdId, me }) {
  const ot = useTable('overtime', householdId, 'starts_at')
  const { s, save: saveSettings } = useOvertimeSettings(householdId, me)
  const planned = occ.end || occ.start
  const dayStr = `${occ.start.getFullYear()}-${String(occ.start.getMonth() + 1).padStart(2, '0')}-${String(occ.start.getDate()).padStart(2, '0')}`
  const row = ot.rows.find((r) => r.event_id === occ.id && r.day === dayStr)
  // Fyll i antal minuter (t.ex. tåget var 53 minuter sent), faktisk sluttid räknas ut
  const [mins, setMins] = useState(row ? String(Math.round((new Date(row.ends_at) - new Date(row.starts_at)) / 60000)) : '')
  // Raden kan komma efter att rutan öppnats (laddas först nu)
  useEffect(() => { if (row && !mins) setMins(String(Math.round((new Date(row.ends_at) - new Date(row.starts_at)) / 60000))) }, [row?.id])
  const n = Number(mins) || 0
  const range = n > 0 ? new Date(planned.getTime() + n * 60000) : null
  const sp = range ? splitOvertime(planned, range, { minMinutes: minOf(s) }) : null
  // OB för det schemalagda passet (inte för övertiden)
  const lay = isLayover(occ.start, occ.end)
  const tk = tourKey(occ.start, occ.title)
  const tour = lay ? (s?.tours?.[tk] || null) : undefined
  const [tf, setTf] = useState(null)
  const obAll = occ.end && occ.end > occ.start ? shiftOb(occ.start, occ.end, [], tour) : null
  const ob = obAll && obAll.enkel + obAll.kval + obAll.storhelg > 0 ? obAll : null
  const save = async () => {
    if (!sp || sp.short) { if (row) await ot.remove(row.id); return }
    const v = { member_id: me.id, day: dayStr, starts_at: planned.toISOString(), ends_at: range.toISOString(), event_id: occ.id }
    if (row) await ot.update(row.id, v); else await ot.insert(v)
  }
  return (
    <div className="card stack ot-event">
      <strong>⏱️ Övertid och OB</strong>
      <div className="row">
        <span className="muted small grow">Planerat slut {hm(planned.toISOString())}. Övertid i minuter:</span>
        <input inputMode="numeric" placeholder="t.ex. 53" value={mins} onChange={(e) => setMins(e.target.value.replace(/\D/g, '').slice(0, 4))} style={{ maxWidth: 90 }} />
      </div>
      {lay && (tf ? <TourForm f={tf} setF={setTf} onSave={(v) => { saveSettings({ tours: { ...(s?.tours || {}), [tk]: v } }); setTf(null) }} />
        : <button className={tour ? 'link small' : 'primary'} onClick={() => setTf({ name: tk, end1: tour?.end1 || '', start2: tour?.start2 || '' })}>{tour ? `🛏️ Överliggning: slut ${tour.end1}, start ${tour.start2} · ändra` : '🛏️ Överliggning: fyll i turens tider'}</button>)}
      {ob && <div className="small"><ObLines sp={ob} day={dayStr} />{n > 0 && <div className="muted">Övertiden efter {hm(planned.toISOString())} ger ingen OB.</div>}</div>}
      {sp && <span className="small">Faktiskt slut <strong>{hm(range.toISOString())}</strong> · {sp.short ? `under ${minOf(s)} minuter ersätts inte` : `${fmtH(sp.total)} övertid${s?.salary ? ` ≈ ${kr(overtimePay(sp, s))}` : ''}`}</span>}
      {(mins || row) && <button className="primary" onClick={save}>{row ? 'Uppdatera övertid' : 'Spara övertid'}</button>}
      {row && <span className="muted small">✓ Sparad{row.reported_at ? ' och rapporterad' : ', samlas under Ekonomi → Övertid'}</span>}
    </div>
  )
}
