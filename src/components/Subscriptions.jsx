import { useState } from 'react'
import { useTable } from '../useTable'
import { today, prettyDay } from '../lib/dates'
import { daysUntil } from '../lib/yearly'
import { MemberTag } from './MemberPicker'
import Sheet, { Fab } from './Sheet'
import SwipeRow from './Swipe'
import { subMonths, perText } from '../lib/repeat'
import { parseKr, nextRenewal, syncSubBill } from '../lib/bills'

const kr = (n) => Math.round(n).toLocaleString('sv-SE') + ' kr'
const blank = (paidBy) => ({ name: '', amount: '', every_months: 1, renews_on: '', cancel_by: '', paid_by: paidBy, note: '' })
export const SUB_SUGGESTIONS = ['Netflix', 'Spotify', 'Disney+', 'HBO Max', 'Viaplay', 'YouTube Premium', 'iCloud', 'Storytel', 'Gym', 'Mobil', 'Bredband', 'Tidning']

// Abonnemang: vad familjen betalar för varje månad, och när något ska sägas upp
// Tjänsterna som föreslås när man lägger till ett abonnemang. Familjen kan ändra listan (households.sub_services).
export const serviceList = (household) => (Array.isArray(household?.sub_services) ? household.sub_services : SUB_SUGGESTIONS.map((name) => ({ name })))

export default function Subscriptions({ householdId, members, household, households }) {
  const subs = useTable('subscriptions', householdId, 'name')
  const bills = useTable('bills', householdId)
  const [edit, setEdit] = useState(null)
  const [editServices, setEditServices] = useState(false)
  const services = serviceList(household)
  const has = new Set(subs.rows.map((x) => x.name.toLowerCase()))
  const parents = members.filter((m) => m.role === 'parent' && m.household_id === householdId)
  const byId = Object.fromEntries(members.map((m) => [m.id, m]))
  const t = today()
  // Kopplingen till räkningarna kom med databasändring 048. Utan den visas inte valet.
  const canSplit = subs.rows.length > 0 && 'bill_id' in subs.rows[0]
  const monthly = (s) => Number(s.amount) / subMonths(s)
  const total = subs.rows.reduce((a, s) => a + monthly(s), 0)

  // Med i räkningsfördelningen? Då finns en räkning som följer abonnemanget. Äldre månader ändras aldrig.
  const inSplit = (s) => !!s.bill_id && bills.rows.some((b) => b.id === s.bill_id && !b.ended_month)
  const remove = (s) => {
    // Räkningen som hör till slutar först när det inte går att ångra längre
    const split = inSplit(s)
    subs.drop(s.id, `${s.name} är borttaget${split ? ', även ur räkningarna' : ''}`, () => { if (split) syncSubBill(bills, s, false, t) })
    return true
  }
  const save = async (e) => {
    e.preventDefault()
    if (!edit.name.trim()) return
    const n = Number(edit.every_months) || 1
    // period behålls för äldre versioner av appen: kvartal räknas där som månad
    const v = { name: edit.name.trim(), amount: parseKr(edit.amount) || 0, every_months: n, period: n === 12 ? 'year' : 'month', renews_on: edit.renews_on || null, cancel_by: edit.cancel_by || null, paid_by: edit.paid_by || null, note: edit.note || null }
    const include = !!edit.split && v.amount > 0
    if (include && !v.paid_by) return alert('Välj vem som betalar, så att det går att fördela.')
    const saved = edit.id ? (await subs.update(edit.id, v)) && { ...edit, ...v } : (await subs.insert(v))?.[0]
    if (!saved) return
    if (include || saved.bill_id) {
      const bill_id = await syncSubBill(bills, saved, include, t)
      if (bill_id === undefined) return
      if (bill_id !== (saved.bill_id || null)) await subs.update(saved.id, { bill_id })
    }
    setEdit(null)
  }

  return (
    <div>
      <div className="stat-tiles">
        <div className="stat-tile"><strong>{kr(total)}</strong><span>i månaden</span></div>
        <div className="stat-tile"><strong>{kr(total * 12)}</strong><span>om året</span></div>
        <div className="stat-tile"><strong>{subs.rows.length}</strong><span>abonnemang</span></div>
      </div>
      {subs.rows.length === 0 && <p className="muted mt">Lägg in era abonnemang med +. Sätt ett datum för uppsägning så påminner appen i tid, t.ex. när en provperiod går ut.</p>}
      <ul className="list mt">
        {[...subs.rows].sort((a, b) => monthly(b) - monthly(a)).map((s) => {
          const cancel = s.cancel_by ? daysUntil(t, s.cancel_by) : null
          return (
            <SwipeRow key={s.id} className="tap" onDelete={() => remove(s)} onClick={() => setEdit({ ...s, every_months: subMonths(s), amount: String(s.amount), renews_on: s.renews_on || '', cancel_by: s.cancel_by || '', note: s.note || '', split: inSplit(s) })}>
              <span className="grow">
                <strong>{s.name}</strong>
                <div className={`small ${cancel !== null && cancel <= 7 ? 'error' : 'muted'}`}>
                  {cancel !== null ? (cancel < 0 ? `Skulle sägas upp ${prettyDay(s.cancel_by)}` : `Säg upp senast ${prettyDay(s.cancel_by)}`) : s.renews_on ? `Förnyas ${prettyDay(nextRenewal(s, t))}` : ({ 1: 'Per månad', 3: 'Per kvartal', 12: 'Per år' })[subMonths(s)]}
                  {inSplit(s) ? ' · i räkningarna' : ''}{s.note ? ` · ${s.note}` : ''}
                </div>
              </span>
              <span className="row">{byId[s.paid_by] && <MemberTag member={byId[s.paid_by]} size={22} />}<strong>{kr(s.amount)}</strong>{subMonths(s) > 1 && <span className="muted small">{perText(subMonths(s))}</span>}
                <button className="icon-btn del" onClick={(e) => { e.stopPropagation(); remove(s) }} aria-label="Ta bort">✕</button></span>
            </SwipeRow>
          )
        })}
      </ul>
      <button className="link small mt" onClick={() => setEditServices(true)}>✎ Ändra listan med tjänster</button>
      <Fab onClick={() => setEdit(blank(parents[0]?.id))} label="Nytt abonnemang" />
      {editServices && <Services services={services} custom={Array.isArray(household?.sub_services)}
        save={(list) => household && households.update(household.id, { sub_services: list })} onClose={() => setEditServices(false)} />}
      {edit && (
        <Sheet title={edit.id ? edit.name : 'Nytt abonnemang'} onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={save}>
            <input placeholder="Namn" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus={!edit.id} list="sub-sugg" />
            <datalist id="sub-sugg">{services.map((x) => <option key={x.name} value={x.name} />)}</datalist>
            {!edit.id && (
              <div className="chips">
                {services.filter((x) => !has.has(x.name.toLowerCase())).map((x) => (
                  <button type="button" key={x.name} className={`chip ${edit.name === x.name ? 'active' : ''}`}
                    onClick={() => setEdit({ ...edit, name: x.name, amount: x.amount ? String(x.amount) : edit.amount, every_months: x.period === 'year' ? 12 : x.period === 'quarter' ? 3 : x.period ? 1 : edit.every_months })}>
                    {x.name}{x.amount ? ` · ${kr(x.amount)}` : ''}
                  </button>
                ))}
                <button type="button" className="chip" onClick={() => setEditServices(true)}>✎ Ändra tjänster</button>
              </div>
            )}
            <div className="row">
              <label className="field"><span className="muted small">Kostar</span><input inputMode="decimal" placeholder="kr" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></label>
              <label className="field"><span className="muted small">Per</span>
                <select value={edit.every_months} onChange={(e) => setEdit({ ...edit, every_months: Number(e.target.value) })}><option value={1}>månad</option><option value={3}>kvartal</option><option value={12}>år</option></select></label>
            </div>
            {parents.length > 1 && (
              <label className="field"><span className="muted small">Betalas av</span>
                <select value={edit.paid_by || ''} onChange={(e) => setEdit({ ...edit, paid_by: e.target.value || null })}>
                  <option value="">Gemensamt</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></label>
            )}
            {canSplit && parents.length > 1 && (
              <label className="row small"><input type="checkbox" checked={!!edit.split} onChange={(e) => setEdit({ ...edit, split: e.target.checked, paid_by: edit.paid_by || (e.target.checked ? parents[0]?.id : null) })} /> Ta med i räkningsfördelningen från den här månaden</label>
            )}
            <div className="row">
              <label className="field"><span className="muted small">Förnyas (valfritt)</span><input type="date" value={edit.renews_on} onChange={(e) => setEdit({ ...edit, renews_on: e.target.value })} /></label>
              <label className="field"><span className="muted small">Säg upp senast</span><input type="date" value={edit.cancel_by} onChange={(e) => setEdit({ ...edit, cancel_by: e.target.value })} /></label>
            </div>
            <input placeholder="Anteckning (t.ex. provperiod, delas med mormor)" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
            <button className="primary">Spara</button>
            {edit.id && <button type="button" className="danger" onClick={() => { if (remove(edit)) setEdit(null) }}>Ta bort</button>}
          </form>
        </Sheet>
      )}
    </div>
  )
}

// Ändra, ta bort och lägg till tjänster i förslagslistan. Pris och period är valfria och fylls i när man väljer tjänsten.
function Services({ services, custom, save, onClose }) {
  const [rows, setRows] = useState(() => services.map((x) => ({ name: x.name, amount: x.amount ? String(x.amount) : '', period: x.period || 'month' })))
  const set = (i, v) => setRows(rows.map((r, j) => (j === i ? { ...r, ...v } : r)))
  const done = () => {
    const seen = new Set()
    const list = rows.map((r) => ({ name: r.name.trim(), amount: Number(String(r.amount).replace(',', '.')) || null, period: r.period }))
      .filter((r) => r.name && !seen.has(r.name.toLowerCase()) && seen.add(r.name.toLowerCase()))
      .map((r) => (r.amount ? r : { name: r.name, period: r.period }))
    save(list); onClose()
  }
  return (
    <Sheet title="Tjänster" onClose={onClose}>
      <p className="muted small">Det här är förslagen när ni lägger till ett abonnemang. Pris är valfritt.</p>
      <ul className="list flush">
        {rows.map((r, i) => (
          <li key={i} className="row service-row">
            <input value={r.name} placeholder="Tjänst" onChange={(e) => set(i, { name: e.target.value })} aria-label="Namn" />
            <input className="svc-amount" inputMode="decimal" placeholder="kr" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} aria-label="Pris" />
            <select value={r.period} onChange={(e) => set(i, { period: e.target.value })} aria-label="Per"><option value="month">/mån</option><option value="quarter">/kv</option><option value="year">/år</option></select>
            <button type="button" className="icon-btn del" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Ta bort ${r.name}`}>✕</button>
          </li>
        ))}
      </ul>
      <button type="button" className="link" onClick={() => setRows([...rows, { name: '', amount: '', period: 'month' }])}>+ Lägg till tjänst</button>
      <button className="primary wide mt" onClick={done}>Spara</button>
      {custom && <button type="button" className="link small mt" onClick={() => { if (confirm('Återställ till standardlistan?')) { save(null); onClose() } }}>Återställ standardlistan</button>}
    </Sheet>
  )
}
