import { useState } from 'react'
import { useTable } from '../useTable'
import { splitBills, remaining } from '../lib/finance'
import { swishUrl } from '../lib/swish'
import { monthStart, addMonths, monthName, today } from '../lib/dates'
import MemberPicker from './MemberPicker'
import SwipeRow from './Swipe'
import Sheet, { Fab } from './Sheet'
import Subscriptions from './Subscriptions'
import Overtime from './Overtime'
import { pickSub, shows } from '../lib/menu'
import { billInMonth, billMonths, hasEarlier, perText } from '../lib/repeat'
import { parseKr, changeBill, endBill } from '../lib/bills'

const kr = (n) => Math.round(n).toLocaleString('sv-SE') + ' kr'

export default function Finance(props) {
  const [saved, setView] = useState(() => { try { return localStorage.getItem('financeView') || 'bills' } catch { return 'bills' } })
  const view = pickSub('finance', saved)
  const on = (k) => shows(`finance.${k}`)
  const pick = (v) => { setView(v); try { localStorage.setItem('financeView', v) } catch { /* */ } }
  return (
    <>
      <div className="seg mb fin-seg">
        {on('bills') && <button className={view === 'bills' ? 'active' : ''} onClick={() => pick('bills')}>Räkningar</button>}
        {on('subs') && <button className={view === 'subs' ? 'active' : ''} onClick={() => pick('subs')}>Abonnemang</button>}
        {props.me?.role !== 'child' && on('overtime') && <button className={view === 'overtime' ? 'active' : ''} onClick={() => pick('overtime')}>Övertid</button>}
      </div>
      {view === 'bills' && <Bills {...props} />}
      {view === 'subs' && <section><h2>Abonnemang</h2><Subscriptions householdId={props.householdId} members={props.members} household={props.household} households={props.households} me={props.me} /></section>}
      {view === 'overtime' && <Overtime householdId={props.householdId} me={props.me} household={props.household} />}
    </>
  )
}

function Bills({ householdId, members, membersTable, go }) {
  const bills = useTable('bills', householdId)
  const settlements = useTable('settlements', householdId, 'month')
  const subs = useTable('subscriptions', householdId, 'name')
  const parents = members.filter((m) => m.role === 'parent')
  const [month, setMonth] = useState(monthStart(today()))
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [paidBy, setPaidBy] = useState(null)
  const [every, setEvery] = useState(1) // 0 = bara denna månad, annars 1, 3 eller 12 månader
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)

  const monthBills = bills.rows.filter((b) => billInMonth(b, month))
  const fixed = monthBills.filter((b) => b.kind === 'fixed')
  const once = monthBills.filter((b) => b.kind === 'once')
  const settled = settlements.rows.find((s) => s.month === month)
  // En reglerad månad räknas med inkomsterna som gällde då
  const oldIncomes = settled?.paid ? settled.incomes : null
  const result = splitBills(
    parents.map((p) => ({ id: p.id, name: p.name, income: oldIncomes?.[p.id] ?? p.monthly_income })),
    monthBills.map((b) => ({ amount: b.amount, paidBy: b.paid_by }))
  )
  const byId = Object.fromEntries(members.map((m) => [m.id, m]))
  const byName = Object.fromEntries(parents.map((m) => [m.name, m]))
  // Kvar att swisha: hela beloppet, eller bara skillnaden om räkningarna ändrats efter att månaden reglerades.
  // Äldre regleringar saknar inkomster, så där räknas skillnaden bara om summan av räkningarna är en annan.
  const untouched = settled?.paid && !settled.incomes && Math.round(settled.total_bills) === Math.round(result.totalBills)
  const left = untouched ? [] : remaining(result.transfers, settled && { from: byId[settled.from_member]?.name, to: byId[settled.to_member]?.name, amount: settled.amount, paid: settled.paid })
  const history = [...settlements.rows].sort((a, b) => b.month.localeCompare(a.month))

  const add = async (e) => {
    e.preventDefault()
    const kronor = parseKr(amount)
    if (!name.trim() || !kronor) return
    // Fasta räkningar börjar den valda månaden, kvartals- och årsräkningar kommer sedan var 3:e eller 12:e månad
    if (!(await bills.insert({ name: name.trim(), amount: kronor, paid_by: paidBy || parents[0]?.id, kind: every ? 'fixed' : 'once', month, every_months: every || null }))) return
    setName(''); setAmount(''); setAdding(false)
  }
  const markPaid = async (t) => {
    // Sparar vad som swishats totalt för månaden, inte bara den sista skillnaden
    const full = result.transfers.length > 1 ? t : result.transfers[0]
    const row = {
      month, from_member: full ? byName[full.from]?.id : settled.from_member, to_member: full ? byName[full.to]?.id : settled.to_member, amount: full ? full.amount : 0,
      total_bills: result.totalBills, paid: true, paid_at: new Date().toISOString(),
      incomes: oldIncomes || Object.fromEntries(parents.map((p) => [p.id, Number(p.monthly_income) || 0]))
    }
    if (settled) await settlements.update(settled.id, row)
    else await settlements.insert(row)
  }

  // Ändra en räkning. Finns den i äldre månader sparas ändringen som en ny räkning från den här månaden,
  // så att det som redan är betalt inte räknas om.
  const saveEdit = async (b, v, all) => {
    const id = await changeBill(bills, b, v, month, all)
    if (!id) return
    setEditing(null)
    // Kommer räkningen från ett abonnemang följer kopplingen med till den nya
    const sub = subOf(b)
    if (sub && id !== b.id) subs.update(sub.id, { bill_id: id })
  }
  const subOf = (b) => subs.rows.find((s) => s.bill_id && s.bill_id === b.id)
  const askRemove = (b) => (hasEarlier(b, month) ? setRemoving(b) : bills.drop(b.id, `${b.name} är borttagen`))

  return (
    <section>
      <div className="row between mb month-nav">
        <button onClick={() => setMonth(addMonths(month, -1))} aria-label="Förra månaden">‹</button>
        <h2 className="cap center-text">{monthName(month)}</h2>
        <button onClick={() => setMonth(addMonths(month, 1))} aria-label="Nästa månad">›</button>
      </div>

      <div className="card stack">
        <h3>Inkomst per månad (netto)</h3>
        {parents.map((p) => (
          <label key={p.id} className="row between">
            <span>{p.name}</span>
            <input inputMode="decimal" defaultValue={p.monthly_income ? String(p.monthly_income).replace('.', ',') : ''} placeholder="0" style={{ maxWidth: 140 }}
              onBlur={(e) => { const n = parseKr(e.target.value) || 0; if (n !== (Number(p.monthly_income) || 0)) membersTable.update(p.id, { monthly_income: n }) }} />
          </label>
        ))}
        {oldIncomes && parents.some((p) => (oldIncomes[p.id] ?? 0) !== (Number(p.monthly_income) || 0)) && <p className="muted small">{monthName(month)} är reglerad och räknas med inkomsterna som gällde då.</p>}
        {parents.length < 2 && <p className="muted small">Bjud in den andra föräldern under Familj för att fördela räkningarna.</p>}
      </div>

      <div className="card stack bill-card">
        <h3>Räkningar</h3>
        <Fab onClick={() => setAdding(true)} label="Ny räkning" />
        {adding && (
        <Sheet title="Ny räkning" onClose={() => setAdding(false)}>
        <form className="stack" onSubmit={add}>
          <div className="seg">
            {[[1, 'Varje månad'], [3, 'Kvartal'], [12, 'År'], [0, `Bara ${monthName(month).split(' ')[0]}`]].map(([n, l]) => (
              <button type="button" key={n} className={every === n ? 'active' : ''} onClick={() => setEvery(n)}>{l}</button>
            ))}
          </div>
          {every > 1 && <p className="muted small">Kommer {every === 3 ? 'var tredje månad' : 'en gång om året'}, med start i {monthName(month)}.</p>}
          <div className="row">
            <input placeholder={every ? 'T.ex. Hyra, el, försäkring' : 'T.ex. Tandläkare, bilreparation'} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <input inputMode="decimal" placeholder="Belopp" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ maxWidth: 110 }} />
          </div>
          <div className="row">
            <span className="muted nowrap">Betalas av</span>
            <MemberPicker members={parents} value={paidBy || parents[0]?.id} onChange={setPaidBy} emptyLabel="Välj" />
          </div>
          <button className="primary">Spara</button>
        </form>
        </Sheet>
        )}
        {monthBills.length === 0 && <p className="muted">Inga räkningar än. Tryck på + för att lägga till.</p>}
        <BillList title="Återkommande" rows={fixed} byId={byId} onEdit={setEditing} onRemove={askRemove} />
        <BillList title="Bara denna månad" rows={once} byId={byId} onEdit={setEditing} onRemove={askRemove} />
        {monthBills.length > 0 && <p className="muted small">Tryck på en räkning för att ändra den.</p>}
        <div className="row between"><strong>Totalt</strong><strong>{kr(result.totalBills)}</strong></div>
      </div>

      {editing && <EditBill bill={editing} month={month} parents={parents} onSave={saveEdit} onClose={() => setEditing(null)} />}
      {removing && (
        <Sheet title={`Ta bort ${removing.name}`} onClose={() => setRemoving(null)}>
          <div className="stack">
            <button className="primary" onClick={() => { endBill(bills, removing, month); setRemoving(null) }}>Från och med {monthName(month)}</button>
            <button className="danger" onClick={() => { bills.drop(removing.id, `${removing.name} är borttagen ur alla månader`); setRemoving(null) }}>Alla månader, även äldre</button>
          </div>
        </Sheet>
      )}

      {(result.totalBills > 0 || left.length > 0) && parents.length > 0 && (
        <div className="card stack">
          <h3>Fördelning</h3>
          {result.rows.map((r) => (
            <div key={r.id}>
              <strong>{r.name} ({Math.round(r.share * 100)} %)</strong>
              <div className="muted small">Ska stå för {kr(r.shouldPayKr)}, betalar själv {kr(r.paid)}</div>
            </div>
          ))}
          {settled?.paid && Number(settled.amount) > 0 && <p className="swish"><span className="ok">✓ {byId[settled.from_member]?.name} swishade {kr(settled.amount)} till {byId[settled.to_member]?.name} {new Date(settled.paid_at).toLocaleDateString('sv-SE')}</span></p>}
          {result.transfers.length === 0 && left.length === 0 && <p className="swish">Ni är kvitt, ingen behöver swisha.</p>}
          {left.map((t, i) => {
            const to = byName[t.to]
            return (
              <div key={i} className="swish stack">
                {settled?.paid && <span className="muted small">Räkningarna har ändrats sedan dess. Kvar att swisha:</span>}
                <span>{t.from} swishar <strong>{kr(t.amount)}</strong> till {t.to}</span>
                <div className="row wrap">
                  {to?.phone
                    ? <a className="button primary" href={swishUrl(to.phone, t.amount, `Räkningar ${monthName(month)}`)}>Öppna Swish</a>
                    : <button className="link" onClick={() => go('family')}>Lägg in {t.to}s mobilnummer för Swish-knapp</button>}
                  <button onClick={() => markPaid(t)}>Markera som swishat</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {history.length > 0 && (
        <>
          <h3>Historik</h3>
          <ul className="list">
            {history.map((s) => (
              <li key={s.id} className="tap" onClick={() => setMonth(s.month)}>
                <span className="cap">{monthName(s.month)}<div className="muted small">Räkningar {kr(s.total_bills)}</div></span>
                <span className="small">{byId[s.from_member]?.name} → {byId[s.to_member]?.name}: <strong>{kr(s.amount)}</strong> {s.paid && '✓'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function BillList({ title, rows, byId, onEdit, onRemove }) {
  if (!rows.length) return null
  return (
    <>
      <h4 className="day">{title}</h4>
      <ul className="list">
        {rows.map((b) => (
          <SwipeRow key={b.id} onDelete={() => onRemove(b)}>
            <button type="button" className="link-inline bill-name" onClick={() => onEdit(b)} aria-label={`Ändra ${b.name}`}>{b.name}<span className="muted small"> · {byId[b.paid_by]?.name || '?'} betalar{billMonths(b) > 1 ? ` · ${perText(billMonths(b)).slice(1)}` : ''}</span></button>
            <span className="meta">
              <strong>{kr(b.amount)}</strong>
              <button className="icon-btn del" onClick={() => onRemove(b)} aria-label={`Ta bort ${b.name}`}>✕</button>
            </span>
          </SwipeRow>
        ))}
      </ul>
    </>
  )
}

function EditBill({ bill, month, parents, onSave, onClose }) {
  const [name, setName] = useState(bill.name)
  const [amount, setAmount] = useState(String(bill.amount).replace('.', ','))
  const [paidBy, setPaidBy] = useState(bill.paid_by)
  const [all, setAll] = useState(false)
  const earlier = hasEarlier(bill, month)
  return (
    <Sheet title="Ändra räkning" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (name.trim() && parseKr(amount)) onSave(bill, { name: name.trim(), amount: parseKr(amount), paid_by: paidBy || parents[0]?.id }, all) }}>
        <div className="row">
          <input aria-label="Namn" value={name} onChange={(e) => setName(e.target.value)} required />
          <input inputMode="decimal" aria-label="Belopp" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ maxWidth: 110 }} required />
        </div>
        <div className="row">
          <span className="muted nowrap">Betalas av</span>
          <MemberPicker members={parents} value={paidBy} onChange={setPaidBy} emptyLabel="Välj" />
        </div>
        {earlier && (
          <div className="seg" role="group" aria-label="Vilka månader?">
            <button type="button" className={all ? '' : 'active'} aria-pressed={!all} onClick={() => setAll(false)}>Från {monthName(month).split(' ')[0]}</button>
            <button type="button" className={all ? 'active' : ''} aria-pressed={all} onClick={() => setAll(true)}>Alla månader</button>
          </div>
        )}
        {earlier && <p className="muted small">{all ? 'Äldre månader räknas om.' : 'Äldre månader ändras inte.'}</p>}
        <button className="primary">Spara</button>
      </form>
    </Sheet>
  )
}
