import { useState } from 'react'
import { useTable } from '../useTable'
import { today, addDays, prettyDay, weekdayName, parseDay } from '../lib/dates'
import { dishList } from '../lib/defaults'
import { suggestWeek } from '../lib/suggest'
import { staleChores } from '../lib/choreRules'
import { reviewDays, markReviewed } from '../lib/review'
import { shows } from '../lib/menu'
import { usePlan, PickSheet } from './Pickups'
import { Picker } from './Meals'
import { MemberTag } from './MemberPicker'
import LateChores from './LateChores'
import ShopForDishes from './ShopForDishes'
import Icon from './Icon'

// Söndagsgenomgången: veckans middagar, hämtning, sysslor och handling, en sak i taget
export default function Review(props) {
  const { householdId, members, people, me, household, guests, go } = props
  const t = today()
  const week = reviewDays(t)
  const plan = useTable('meal_plan', householdId, 'day'), dishes = useTable('dishes', householdId), pantry = useTable('pantry_items', householdId, 'best_before')
  const dishItems = useTable('dish_items', householdId, 'dish'), chores = useTable('chores', householdId), events = useTable('events', householdId, 'starts_at')
  const items = useTable('shopping_items', householdId), lists = useTable('shopping_lists', householdId)
  const everyone = [...(people || members), ...(guests || []).map((g) => ({ ...g, role: 'guest', short: g.name.slice(0, 1).toUpperCase() }))]
  const pk = usePlan({ ...props, people: everyone, events: events.rows, start: week[0], count: week.length })
  const [i, setI] = useState(0)
  const [picking, setPicking] = useState(null)
  const [who, setWho] = useState(null)
  const [shopFor, setShopFor] = useState(null)
  const byId = Object.fromEntries(everyone.map((m) => [m.id, m]))

  const all = dishList(dishes.rows, household?.hidden_dishes)
  const planFor = (d) => plan.rows.find((p) => p.day === d)
  const dinners = week.map(planFor).filter(Boolean)
  const setDish = async (day, dish) => { const p = planFor(day); setPicking(null); if (p) await plan.update(p.id, { dish }); else await plan.insert({ day, dish }) }
  const fill = async () => {
    const picks = suggestWeek({ all, plan: plan.rows, days: week, today: t, pantry: pantry.rows, dishItems: dishItems.rows })
    if (picks.length) await plan.insert(picks.map(({ day, dish }) => ({ day, dish })))
  }

  const now = new Date()
  const slots = pk.days.flatMap(({ d, rows }) => rows.flatMap(({ kid, slots }) => slots.filter((s) => s.at > now).map((s) => ({ d, kid, s }))))
  const open = slots.filter(({ s }) => !s.name && !s.p)
  const late = chores.rows.filter((c) => !c.car_id)
  const lateN = staleChores(late, t, 0).length
  const nobody = late.filter((c) => !c.done && !c.assigned_to && c.due_date && c.due_date >= t && c.due_date <= week.at(-1)).sort((a, b) => a.due_date.localeCompare(b.due_date))
  const mainList = lists.rows.find((l) => l.is_default)
  const toBuy = items.rows.filter((x) => !x.done && x.list_id === mainList?.id)

  const parents = members.filter((m) => m.role !== 'child' && m.household_id === householdId)
  const steps = [
    shows('meals') && { id: 'food', title: 'Vad äter vi?', done: dinners.length === week.length, body: (
      <>
        <ul className="list">
          {week.map((d) => { const p = planFor(d); return (
            <li key={d} className="tap" onClick={() => setPicking(d)}>
              <span><span className="muted small cap rv-day">{weekdayName(d, 'short').replace('.', '')} {parseDay(d).getDate()}</span>{p ? p.dish : <span className="muted">Inte bestämt</span>}</span>
              <span className="muted small">{p ? 'Byt' : 'Välj'}</span>
            </li>) })}
        </ul>
        {dinners.length < week.length && <button className="wide" onClick={fill}><Icon name="dice" size={18} /> Föreslå resten</button>}
      </>) },
    shows('pickups') && slots.length > 0 && { id: 'pickup', title: 'Vem lämnar och hämtar?', done: !open.length, body: open.length ? (() => {
      const { d, kid, s } = open[0]
      return (
        <div className="card stack rv-q" key={d + kid.id + s.kind}>
          <span className="muted small">{open.length === 1 ? 'Sista frågan' : `${open.length} kvar`}</span>
          <strong className="row"><MemberTag member={kid} size={26} /> {s.kind === 'lamna' ? 'Lämna' : 'Hämta'} {kid.name} {prettyDay(d)} kl {s.time}</strong>
          <div className="rv-who">{parents.map((m) => <button key={m.id} onClick={() => pk.set({ kid, day: d, kind: s.kind }, m)}><MemberTag member={m} size={28} /> {m.name}</button>)}</div>
          <button className="link" onClick={() => setWho({ kid, day: d, kind: s.kind, label: s.label, time: s.time, at: s.at })}>Någon annan</button>
        </div>)
    })() : <ul className="list">{slots.map(({ d, kid, s }) => <li key={d + kid.id + s.kind}><span><span className="muted small cap rv-day">{weekdayName(d, 'short').replace('.', '')}</span>{s.label} {kid.name} {s.time}</span><span className="small">{s.name}</span></li>)}</ul> },
    shows('chores') && (lateN > 0 || nobody.length > 0) && { id: 'chores', title: 'Vad ska göras?', done: false, body: (
      <>
        <LateChores chores={chores} rows={late} byId={byId} days={0} title="Sena sysslor" />
        {nobody.length > 0 && <><p className="muted small">De här saknar någon den här veckan</p>
          <ul className="list">{nobody.slice(0, 8).map((c) => (
            <li key={c.id}><span>{c.title}<div className="muted small">{prettyDay(c.due_date)}</div></span>
              <span className="row">{parents.map((m) => <button key={m.id} className="rv-pick" aria-label={`${c.title}: ${m.name}`} onClick={() => chores.update(c.id, { assigned_to: m.id })}><MemberTag member={m} size={28} /></button>)}</span></li>))}</ul></>}
      </>) },
    shows('shopping') && { id: 'shop', title: 'Vad behöver vi handla?', done: false, body: (
      <>
        {dinners.length > 0 && <button className="wide" onClick={() => setShopFor(dinners.map((p) => p.dish))}><Icon name="cart" size={18} /> Lägg till varor till {dinners.length} {dinners.length === 1 ? 'middag' : 'middagar'}</button>}
        <p className="muted small">{toBuy.length ? `${toBuy.length} på listan: ${toBuy.slice(0, 8).map((x) => x.name).join(', ')}${toBuy.length > 8 ? '…' : ''}` : 'Listan är tom.'}</p>
      </>) }
  ].filter(Boolean)
  const n = Math.min(i, steps.length), step = steps[n]
  const next = () => { setI(n + 1); window.scrollTo(0, 0); if (n + 1 === steps.length) markReviewed(t) }

  return (
    <section>
      <h2>{week.length === 7 ? 'Veckan som kommer' : 'Resten av veckan'}</h2>
      <p className="muted small">{prettyDay(week[0])} till {prettyDay(week.at(-1))}</p>
      <div className="rv-steps" aria-label={`Steg ${Math.min(n + 1, steps.length)} av ${steps.length}`}>{steps.map((s, k) => <i key={s.id} className={k < n ? 'on' : k === n ? 'now' : ''} />)}</div>
      {step ? (
        <div key={step.id} className="rv-step">
          <h3>{step.title}</h3>
          {step.body}
          <div className="row rv-nav">
            {n > 0 && <button onClick={() => setI(n - 1)}>Tillbaka</button>}
            <button className={`grow ${step.done || step.id === 'shop' ? 'primary' : ''}`} onClick={next}>{step.done || step.id === 'shop' ? 'Nästa' : 'Hoppa över resten'}</button>
          </div>
        </div>
      ) : (
        <div className="rv-step card stack">
          <h3>Klart! ✓</h3>
          <ul className="rv-sum">
            {shows('meals') && <li>🍝 {dinners.length} av {week.length} middagar bestämda</li>}
            {shows('pickups') && slots.length > 0 && <li>🚸 {open.length ? `${open.length} ${open.length === 1 ? 'tid' : 'tider'} saknar någon` : 'Alla lämningar och hämtningar har någon'}</li>}
            {shows('chores') && <li>✅ {lateN ? `${lateN} ${lateN === 1 ? 'sen syssla' : 'sena sysslor'} kvar` : 'Inga sena sysslor'}</li>}
            {shows('shopping') && <li>🛒 {toBuy.length} {toBuy.length === 1 ? 'vara' : 'varor'} att handla</li>}
          </ul>
          <button className="primary" onClick={() => go('today')}>Till Idag</button>
          <button className="link" onClick={() => setI(0)}>Gå igenom igen</button>
        </div>
      )}
      {picking && <Picker day={picking} all={all} current={planFor(picking)?.dish} onPick={(dish) => setDish(picking, dish)} onClose={() => setPicking(null)} />}
      {who && <PickSheet pick={who} t={t} members={members} people={everyone} parents={parents} events={events.rows} onPick={async (p) => { await pk.set(who, p); setWho(null) }} onClose={() => setWho(null)} />}
      {shopFor && <ShopForDishes householdId={householdId} me={me} dishes={shopFor} title="Handla till veckan" onClose={() => setShopFor(null)} />}
    </section>
  )
}
