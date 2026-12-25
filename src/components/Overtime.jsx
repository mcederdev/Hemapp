import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useTable } from '../useTable'
import { today, prettyDay, monthName } from '../lib/dates'
import { expandEvents } from '../lib/events'
import { guessCategory } from '../lib/categories'
import { splitOvertime, overtimePay, rates, fmtH, reportDay, splitOb, shiftOb, isLayover, tourKey, obPay, monthlyTotals, OB_RATES, OB_RATES_FROM } from '../lib/overtime'
import Sheet from './Sheet'

const kr = (n) => Math.round(n).toLocaleString('sv-SE') + ' kr'
const krx = (n) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr'
const hm = (iso) => new Date(iso).toTimeString().slice(0, 5)
const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const minOf = (s) => (s?.min_minutes ?? 15)
const split = (r, s) => splitOvertime(new Date(r.starts_at), new Date(r.ends_at), { freeDay: r.free_day, minMinutes: minOf(s) })
// Från- och tilltid samma dag, tilltid före fråntid = över midnatt
export function toRange(day, from, to) {
  const s = new Date(`${day}T${from}`), e = new Date(`${day}T${to}`)
  if (e <= s) e.setDate(e.getDate() + 1)
  return [s, e]
}
export function useOvertimeSettings(householdId, me) {
  const t = useTable('overtime_settings', householdId)
  const s = t.rows.find((r) => r.member_id === me.id)
  const save = async (v) => { const { error } = await supabase.from('overtime_settings').upsert({ member_id: me.id, household_id: householdId, ...v }); if (error) alert(error.message); t.reload() }
  return { s, save, loading: t.loading }
}

// Ekonomi → Övertid: allt som ska rapporteras, kalkylator och lön. Syns bara för den inloggade.
export default function Overtime({ householdId, me, household }) {
  const ot = useTable('overtime', householdId, 'starts_at')
  const { s, save, loading } = useOvertimeSettings(householdId, me)
  const [salary, setSalary] = useState('')
  const [editSalary, setEditSalary] = useState(false)
  const [form, setForm] = useState(null)
  const [showOld, setShowOld] = useState(false)
  const [obForm, setObForm] = useState(null)
  const t = today()
  const mine = ot.rows.filter((r) => r.member_id === me.id)
  const open = mine.filter((r) => !r.reported_at).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const done = mine.filter((r) => r.reported_at).sort((a, b) => b.starts_at.localeCompare(a.starts_at))
  const sum = (list) => list.reduce((a, r) => { const x = split(r, s); return { day: a.day + x.day, other: a.other + x.other, pay: a.pay + overtimePay(x, s) } }, { day: 0, other: 0, pay: 0 })
  const tot = sum(open)
  const r = rates(s)
  const report = async () => {
    if (!confirm('Har du lagt in övertiden i arbetsgivarens system?')) return
    const at = new Date().toISOString()
    for (const x of open) await ot.update(x.id, { reported_at: at })
  }
  const saveForm = async (e) => {
    e.preventDefault()
    const [st, en] = toRange(form.day, form.from, form.to)
    const v = { member_id: me.id, day: form.day, starts_at: st.toISOString(), ends_at: en.toISOString(), free_day: form.free, note: form.note || null }
    if (form.id) await ot.update(form.id, v); else await ot.insert(v)
    setForm(null)
  }
  const preview = form?.from && form?.to ? (() => { const [st, en] = toRange(form.day, form.from, form.to); return splitOvertime(st, en, { freeDay: form.free, minMinutes: minOf(s) }) })() : null
  const rd = reportDay(t)

  // Jobbpass ur schemat (mina, med tid, kategori jobb) från ett år bakåt till nästa månads slut
  const events = useTable('events', householdId, 'starts_at')
  const rules = household?.category_rules || []
  const n0 = new Date(), from = new Date(n0.getFullYear() - 1, n0.getMonth(), 1), to = new Date(n0.getFullYear(), n0.getMonth() + 2, 1)
  const jobs = events.rows.filter((e) => e.member_id === me.id && !e.all_day && (e.category || guessCategory(e.title, rules)) === 'jobb')
  const shifts = expandEvents(jobs, from, to).filter((o) => o.start >= from)
  const tours = s?.tours || {}
  const months = monthlyTotals(shifts, mine, s, minOf(s), tours)
  // Överliggningar i schemat som saknar turtider, de närmaste först
  const missing = [...new Set(shifts.filter((o) => isLayover(o.start, o.end) && !tours[tourKey(o.start, o.title)]).map((o) => tourKey(o.start, o.title)))].sort()
  const [tourForm, setTourForm] = useState(null)
  const monthKeys = Object.keys(months).sort().reverse()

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
  return (
    <section>
      <h2>Övertid</h2>
      <div className="card stack ot-sum">
        <span className="muted small">Att rapportera{open.length ? ` · ${open.length} pass` : ''}</span>
        <strong className="big-num">{kr(tot.pay)}</strong>
        <span className="small">{fmtH(tot.day + tot.other)}{tot.day ? ` · vardag 06–20 ${fmtH(tot.day)}` : ''}{tot.other ? ` · annan tid ${fmtH(tot.other)}` : ''}</span>
        <span className="muted small">Lägg in den i arbetsgivarens system senast {prettyDay(rd).replace(/\.$/, '')}. Du får en påminnelse den dagen.</span>
        {open.length > 0 && <button className="primary" onClick={report}>✓ Inlagt i arbetsgivarens system</button>}
      </div>
      <ul className="list">
        {open.map((x) => <Row key={x.id} x={x} s={s} onOpen={() => setForm({ id: x.id, day: localDay(x.starts_at), from: hm(x.starts_at), to: hm(x.ends_at), free: x.free_day, note: x.note || '' })} />)}
      </ul>
      {open.length === 0 && <p className="muted">Ingen övertid att rapportera. Tryck på ett jobbpass i kalendern och fyll i när du faktiskt slutade, eller lägg till här nedan.</p>}
      <button className="wide" onClick={() => setForm({ day: t, from: '', to: '', free: false, note: '' })}>➕ Lägg till / räkna ut övertid</button>

      <div className="card small mt">
        <div className="row between"><span>Vardag 06–20</span><strong>{krx(r.day)}/h</strong></div>
        <div className="row between"><span>Annan tid, helg, ledig dag, aftnar</span><strong>{krx(r.other)}/h</strong></div>
        <p className="muted small">Lön {kr(s.salary)} / {s.div_day || 94} och / {s.div_other || 72}. Semestertillägg ingår. {minOf(s) ? 'Under 15 minuter i följd ersätts inte. ' : ''}<button className="link small" onClick={() => setEditSalary(true)}>Ändra lön</button></p>
      </div>

      <h3 className="mt">OB och övertid per månad</h3>
      {missing.length > 0 && (
        <div className="card stack ob-missing">
          <strong>🛏️ Fyll i tider för {missing.length === 1 ? 'en överliggning' : `${missing.length} överliggningar`}</strong>
          <span className="muted small">Tills dess räknas vilan som 22–06 och OB är uppskattad.</span>
          <div className="row wrap">{missing.map((tt) => <button key={tt} className="primary" onClick={() => setTourForm({ name: tt, end1: '', start2: '' })}>{tourLabel(tt)}</button>)}</div>
        </div>
      )}
      {monthKeys.length === 0 && <p className="muted small">Inga jobbpass i kalendern än. Pass som har kategorin Jobb räknas in automatiskt.</p>}
      <ul className="list ob-months">
        {monthKeys.map((k) => <MonthRow key={k} k={k} x={months[k]} now={t.slice(0, 7)} defaultOpen={k <= t.slice(0, 7) && monthKeys.filter((m) => m <= t.slice(0, 7))[0] === k} />)}
      </ul>
      <p className="muted small">OB räknas från dina schemalagda jobbpass. Tid som ligger som övertid ger ingen OB. På överliggningar ger den obetalda vilan ingen OB och kvartstiden räknas som ¼.</p>
      {Object.keys(tours).length > 0 && <details className="small mt"><summary>Turregister ({Object.keys(tours).length})</summary>
        <ul className="list">{Object.entries(tours).sort().reverse().map(([name, v]) => <li key={name} className="tap" onClick={() => setTourForm({ name, ...v })}><span>{tourLabel(name)}</span><span className="muted">slut dag 1 {v.end1} · start dag 2 {v.start2}</span></li>)}</ul>
      </details>}
      {tourForm && <Sheet title={`Överliggning ${tourLabel(tourForm.name)}`} onClose={() => setTourForm(null)}>
        <TourForm f={tourForm} setF={setTourForm} onSave={(v) => { save({ tours: { ...tours, [tourForm.name]: v } }); setTourForm(null) }} onRemove={tours[tourForm.name] ? () => { const n = { ...tours }; delete n[tourForm.name]; save({ tours: n }); setTourForm(null) } : null} />
      </Sheet>}

      <button className="wide mt" onClick={() => setObForm({ day: t, from: '', to: '' })}>🌙 Räkna ut OB och storhelgstillägg</button>

      {done.length > 0 && <button className="link small mt" onClick={() => setShowOld(!showOld)}>{showOld ? 'Dölj rapporterad' : `Visa rapporterad övertid (${done.length})`}</button>}
      {showOld && <ul className="list">{done.map((x) => <Row key={x.id} x={x} s={s} onOpen={() => {}} />)}</ul>}

      {obForm && <ObSheet f={obForm} setF={setObForm} />}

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
            <input placeholder="Anteckning (valfritt)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            {preview && (
              <div className="card small">
                {preview.short ? <span className="muted">Under {minOf(s)} minuter ersätts inte.</span> : <>
                  {preview.day > 0 && <div className="row between"><span>Vardag 06–20: {fmtH(preview.day)}</span><span>{kr(preview.day / 60 * r.day)}</span></div>}
                  {preview.other > 0 && <div className="row between"><span>Annan tid: {fmtH(preview.other)}</span><span>{kr(preview.other / 60 * r.other)}</span></div>}
                  <div className="row between"><strong>Totalt {fmtH(preview.total)}</strong><strong>{kr(overtimePay(preview, s))}</strong></div>
                </>}
              </div>
            )}
            <button className="primary">Spara</button>
            {form.id && <button type="button" className="danger" onClick={() => { ot.remove(form.id); setForm(null) }}>Ta bort</button>}
          </form>
        </Sheet>
      )}
    </section>
  )
}

// "2026-11 M1L494" → "M1L494 · november 2026"
const tourLabel = (key) => { const [m, ...t] = key.split(' '); return /^\d{4}-\d{2}$/.test(m) ? `${t.join(' ')} · ${monthName(m + '-01')}` : key }

// Tider för en överliggning: när turen slutar dag 1 och börjar igen dag 2
function TourForm({ f, setF, onSave, onRemove }) {
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSave({ end1: f.end1, start2: f.start2 }) }}>
      <p className="muted small">Kolla i månadens turlista, tiderna gäller bara {tourLabel(f.name).split(' · ')[1] || 'den här månaden'}. Obetald vila (normalt 22–06) ger ingen OB. Tiden från turslut till 22 och från 06 till turstart är kvartstid och räknas som ¼.</p>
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
function MonthRow({ k, x, now, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen)
  const obMin = x.enkel + x.kval + x.storhelg
  const label = monthName(k + '-01')
  return (
    <li className="tap stack" onClick={() => setOpen(!open)} aria-expanded={open}>
      <div className="row between"><strong>{label[0].toUpperCase() + label.slice(1)}{k > now ? ' · planerat' : k === now ? ' · hittills + planerat' : ''}</strong><strong>{x.missing ? '≈ ' : ''}{kr(x.ob + x.ot)}</strong></div>
      {!open && <span className="muted small">OB {kr(x.ob)}{x.otCount ? ` · övertid ${kr(x.ot)}` : ''}</span>}
      {open && <div className="small ob-month">
        {['enkel', 'kval', 'storhelg'].map((t) => <div key={t} className="row between"><span>{OB_LABEL[t]}: {fmtH(x[t])}</span><span>{krx(x[t] / 60 * OB_RATES[t])}</span></div>)}
        <div className="row between"><strong>OB totalt {obMin ? fmtH(obMin) : ''} · {x.shifts} pass</strong><strong>{krx(x.ob)}</strong></div>
        <div className="row between mt"><span>Övertid {x.otCount ? `${fmtH(x.otDay + x.otOther)} · ${x.otCount} st` : '–'}{x.otOther ? ` (annan tid ${fmtH(x.otOther)})` : ''}</span><span>{krx(x.ot)}</span></div>
      </div>}
    </li>
  )
}

const OB_LABEL = { storhelg: 'Storhelg', kval: 'Kvalificerad OB', enkel: 'Enkel OB' }
function ObLines({ sp }) {
  const kinds = ['storhelg', 'kval', 'enkel'].filter((k) => sp[k] > 0)
  if (!kinds.length) return <span className="muted">Ingen OB på det här passet.</span>
  const tot = kinds.reduce((a, k) => a + sp[k], 0)
  return <>
    {kinds.map((k) => <div key={k} className="row between"><span>{OB_LABEL[k]}: {fmtH(sp[k])}</span><span>{krx(sp[k] / 60 * OB_RATES[k])}</span></div>)}
    <div className="row between"><strong>OB totalt {fmtH(tot)}</strong><strong>{krx(obPay(sp))}</strong></div>
  </>
}

// Kalkylator för OB och storhelg på ett ordinarie pass. Sparar inget.
function ObSheet({ f, setF }) {
  const sp = f.from && f.to ? (() => { const [st, en] = toRange(f.day, f.from, f.to); return splitOb(st, en) })() : null
  return (
    <Sheet title="OB och storhelg" onClose={() => setF(null)}>
      <div className="stack">
        <p className="muted small">Fyll i ditt ordinarie pass, som det var schemalagt.</p>
        <label className="field"><span className="muted small">Dag</span><input type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>
        <div className="row">
          <label className="field"><span className="muted small">Från</span><input type="time" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
          <label className="field"><span className="muted small">Till</span><input type="time" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        </div>
        {sp && <div className="card small"><ObLines sp={sp} /></div>}
        <p className="muted small">⚠️ Övertid ger aldrig OB eller storhelgstillägg. Tar du ett extrapass eller blir kvar 1–2 timmar räknas den tiden bara som övertid. Räkna den under ”Lägg till / räkna ut övertid”.</p>
        <div className="card small">
          <div className="row between"><span>Enkel (19–22 vardagar)</span><strong>{krx(OB_RATES.enkel)}/h</strong></div>
          <div className="row between"><span>Kvalificerad (natt 22–06, helg fre 19–mån 07, klämdagar)</span><strong>{krx(OB_RATES.kval)}/h</strong></div>
          <div className="row between"><span>Storhelg (påsk, pingst, midsommar, jul, nyår, 6 juni)</span><strong>{krx(OB_RATES.storhelg)}/h</strong></div>
          <p className="muted small">Belopp från {OB_RATES_FROM}, semestertillägg ingår.</p>
        </div>
      </div>
    </Sheet>
  )
}

function Row({ x, s, onOpen }) {
  const sp = split(x, s)
  return (
    <li className="tap" onClick={onOpen}>
      <span>{prettyDay(localDay(x.starts_at))} · {hm(x.starts_at)}–{hm(x.ends_at)}
        <div className="muted small">{fmtH(sp.total)}{sp.other && sp.day ? ` (${fmtH(sp.other)} annan tid)` : sp.other ? ' · annan tid' : ''}{x.note ? ` · ${x.note}` : ''}{x.reported_at ? ' · ✓ rapporterad' : ''}</div></span>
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
      {ob && <div className="small"><ObLines sp={ob} />{n > 0 && <div className="muted">Övertiden efter {hm(planned.toISOString())} ger ingen OB.</div>}</div>}
      {sp && <span className="small">Faktiskt slut <strong>{hm(range.toISOString())}</strong> · {sp.short ? `under ${minOf(s)} minuter ersätts inte` : `${fmtH(sp.total)} övertid${s?.salary ? ` ≈ ${kr(overtimePay(sp, s))}` : ''}`}</span>}
      {(mins || row) && <button className="primary" onClick={save}>{row ? 'Uppdatera övertid' : 'Spara övertid'}</button>}
      {row && <span className="muted small">✓ Sparad{row.reported_at ? ' och rapporterad' : ', samlas under Ekonomi → Övertid'}</span>}
    </div>
  )
}
