import { seasonEmoji } from '../lib/accent'
import { useState } from 'react'
import { useNow } from '../lib/useNow'
import { useTable } from '../useTable'
import { dishList } from '../lib/defaults'
import { expandEvents, dayList, shortLine, timeOf } from '../lib/events'
import { today, parseDay, addDays, startOfWeek, dayOf } from '../lib/dates'
import { completeChore, showToday } from './Chores'
import { MemberTag } from './MemberPicker'
import { Picker } from './Meals'
import EventRow from './EventRow'
import FamilyStrip, { forFocus } from './FamilyStrip'
import SwipeRow, { Check } from './Swipe'
import Icon from './Icon'
import ShopForDishes from './ShopForDishes'
import { DishView } from './Recipe'
import { rowFor, hasRecipe } from '../lib/dishdata'
import Notes, { Soon, NoteButton } from './Notes'
import { CustodyLine } from './Custody'
import QuickAdd from './QuickAdd'
import Pickups from './Pickups'
import PushCard from './PushCard'
import Fold, { Movable, FoldProvider, useFoldOrder } from './Fold'
import SearchSheet from './SearchSheet'
import MedicineToday from './MedicineToday'
import { shows } from '../lib/menu'
import { offerReview } from '../lib/review'
import { nowNext } from '../lib/nowNext'

// Bygger dagens flöde: händelser och middag i tidsordning, med nu-linjen på rätt plats
export function buildFlow({ events, day, dinner, now, focus, withDinner = true }) {
  const d0 = new Date(day); d0.setHours(0, 0, 0, 0)
  const d1 = new Date(d0); d1.setDate(d1.getDate() + 1)
  const occ = dayList(expandEvents(events.filter((e) => forFocus(focus, e.member_id)), d0, d1), d0)
  const allDay = occ.filter((o) => o.all_day || (o.start < d0 && o.end && o.end >= d1))
  const timed = occ.filter((o) => !allDay.includes(o)).map((o) => ({ type: 'event', at: o.start < d0 ? d0 : o.start, end: o.end || o.start, occ: o }))
  const dinnerAt = new Date(d0); dinnerAt.setHours(18, 0, 0, 0)
  if (withDinner) timed.push({ type: 'dinner', at: dinnerAt, end: new Date(dinnerAt.getTime() + 3600000), dinner })
  timed.sort((a, b) => a.at - b.at)
  const isToday = now >= d0 && now < d1
  if (isToday) {
    const i = timed.findIndex((x) => x.at > now)
    timed.splice(i === -1 ? timed.length : i, 0, { type: 'now', at: now })
  }
  return { allDay, flow: timed, d0 }
}

// Det viktigaste först: vad som pågår och vad som kommer härnäst
function NowNext({ events, now, byId, go }) {
  const { current, next, tomorrow } = nowNext(events, now)
  if (!current && !next) return null
  const who = (o) => (byId[o.member_id] ? <MemberTag member={byId[o.member_id]} size={20} /> : null)
  return (
    <button className="now-next" onClick={() => go('calendar')}>
      {current && <span className="nn-row"><span className="nn-tag on">Nu</span>{who(current)}<span className="nn-title">{current.title}</span><span className="muted small">till {timeOf(current.end)}</span></span>}
      {next && <span className="nn-row"><span className="nn-tag">{tomorrow ? 'Imorgon' : 'Härnäst'}</span>{who(next)}<span className="nn-title">{next.title}</span><span className="muted small">kl {timeOf(next.start)}</span></span>}
    </button>
  )
}

export default function Today({ householdId, members, people, go, me, focus, setFocus, custody, linked, household, guests }) {
  const events = useTable('events', householdId, 'starts_at')
  const chores = useTable('chores', householdId)
  const meals = useTable('meal_plan', householdId, 'day')
  const dishItems = useTable('dish_items', householdId, 'dish')
  const [recipe, setRecipe] = useState(null)
  const dishes = useTable('dishes', householdId)
  const items = useTable('shopping_items', householdId)
  const lists = useTable('shopping_lists', householdId)
  const [picking, setPicking] = useState(false)
  const [shopFor, setShopFor] = useState(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const now = useNow()
  const byId = Object.fromEntries(members.map((m) => [m.id, m]))

  const t = today()
  const d0 = parseDay(t), d1 = new Date(d0); d1.setDate(d1.getDate() + 1)
  const d2 = new Date(d1); d2.setDate(d2.getDate() + 1)
  const dinner = meals.rows.find((m) => m.day === t)
  const { allDay, flow } = buildFlow({ events: events.rows, day: d0, dinner, now, focus, withDinner: false })
  const tomorrows = dayList(expandEvents(events.rows.filter((e) => forFocus(focus, e.member_id)), d1, d2), d1).filter((o) => o.all_day || o.start >= d1)

  // Bilens sysslor syns här bara när de har ett datum som är idag eller passerat (t.ex. bokad service)
  const mine = chores.rows.filter((c) => !c.car_id || (shows('car.todo') && (c.done || (c.due_date && c.due_date <= t)))).filter((c) => forFocus(focus, c.done ? c.done_by || c.assigned_to : c.assigned_to))
  // Idag: det som ska göras idag eller är sent, plus veckans/månadens återkommande
  const todo = mine.filter((c) => showToday(c, t))
    .sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9'))
  const doneToday = mine.filter((c) => c.done && c.done_at && dayOf(c.done_at) === t)
  const overdue = {}
  for (const c of chores.rows) if (!c.done && c.due_date && c.due_date < t && c.assigned_to) overdue[c.assigned_to] = (overdue[c.assigned_to] || 0) + 1

  const late = todo.filter((c) => c.due_date && c.due_date < t).length
  const upcoming = flow.filter((x) => x.type === 'event' && x.end >= now)
  // Det som redan varit idag fälls ihop till en rad
  const pastN = flow.filter((x) => x.type !== 'now' && x.end < now).length
  const next = upcoming[0]?.occ
  const daySummary = upcoming.length === 0 ? (allDay.length ? `Heldag: ${allDay.map((o) => o.title).join(', ')}` : 'Inget mer i kalendern idag')
    : `${upcoming.length} kvar idag · nästa ${next ? `${next.title} kl ${timeOf(next.start)}` : ''}`
  const fold = useFoldOrder()
  const defaultList = lists.rows.find((l) => l.is_default)
  const toBuy = items.rows.filter((i) => !i.done && i.list_id === defaultList?.id)
  const prio = toBuy.filter((i) => i.prio)
  const otherLists = lists.rows.filter((l) => !l.is_default && !l.archived && l.for_date && l.for_date >= t)

  const allDishes = dishList(dishes.rows, household?.hidden_dishes)
  const setDinner = async (dish) => {
    if (dinner) await meals.update(dinner.id, { dish })
    else await meals.insert({ day: t, dish })
    setPicking(false)
  }

  // Rutor utan innehåll idag visas inte. En rad längre ner säger vad som är lugnt, så att inget verkar ha försvunnit.
  const dayEmpty = !events.loading && allDay.length + flow.filter((x) => x.type === 'event').length === 0 && tomorrows.length === 0
  const choresEmpty = !chores.loading && todo.length === 0 && doneToday.length === 0
  const shopEmpty = !items.loading && !lists.loading && toBuy.length === 0 && otherLists.length === 0
  const quiet = [dayEmpty && 'inget i kalendern', shows('chores') && choresEmpty && 'inga sysslor', shows('shopping') && shopEmpty && 'inget att handla'].filter(Boolean)

  const hour = now.getHours()
  const greet = hour < 10 ? 'God morgon' : hour < 17 ? 'Hej' : 'God kväll'
  const focusName = byId[focus]?.name

  return (
    <section className="today">
      <header className="today-head">
        <button className="search-btn" onClick={() => setSearching(true)} aria-label="Sök i hela appen"><Icon name="search" size={22} /></button>
        <h2>{greet}, {me.name}!{household?.theme?.season !== false && <span className="season"> {seasonEmoji(today())}</span>}</h2>
        <p className="muted cap">{d0.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </header>

      <NowNext events={events.rows.filter((e) => forFocus(focus, e.member_id))} now={now} byId={byId} go={go} />
      <FamilyStrip members={members} focus={focus} setFocus={setFocus} counts={overdue} extra={<NoteButton onClick={() => setNoteOpen(true)} />} />
      <Notes householdId={householdId} members={members} me={me} guests={guests} open={noteOpen} setOpen={setNoteOpen} />
      <CustodyLine custody={(custody || []).filter((c) => forFocus(focus, c.child_id))} members={members} me={me} linked={linked} household={household} />
      {shows('review') && offerReview(t) && (
        <button className="card review-card" onClick={() => go('review')}>
          <span><strong>Planera veckan</strong><span className="muted small">Middagar, hämtning, sysslor och handling på några minuter</span></span><Icon name="chevron" size={18} />
        </button>
      )}
      <PushCard me={me} />
      <FoldProvider value={fold}>
      <div className="today-cards">
      {shows('medicine') && <MedicineToday householdId={householdId} members={members} people={people} me={me} custody={custody} focus={focus} />}
      {shows('pickups') && <Pickups householdId={householdId} members={members} people={[...(people || members), ...(guests || []).map((g) => ({ ...g, role: 'guest', short: g.name.slice(0, 1).toUpperCase() }))]} me={me} custody={custody} events={events.rows} household={household} go={go} />}

      {shows('meals') && <Movable id="dinner" className={shows('shopping') && !shopEmpty ? 'half' : ''}>
      <div className="hero">
        <div className="hero-label"><Icon name="food" size={16} /> Middag ikväll</div>
        <div className="hero-dish">{dinner ? dinner.dish : 'Inte bestämt än'}</div>
        <div className="row">
          <button className="hero-btn" onClick={() => setPicking(true)}><Icon name="dice" size={18} /> {dinner ? 'Byt' : 'Tips'}</button>
          {dinner && <button className="hero-btn" onClick={() => setShopFor([dinner.dish])}><Icon name="cart" size={18} /> Varor</button>}
          {dinner && hasRecipe(rowFor(dishItems.rows, dinner.dish)) && <button className="hero-btn" onClick={() => setRecipe(dinner.dish)}>📖 Recept</button>}
          <button className="hero-btn ghost" onClick={() => go('meals')}>Veckomeny</button>
        </div>
      </div>
      </Movable>}

      {!dayEmpty && <Fold id="day" onOpen={() => go('calendar')} title={<><Icon name="calendar" size={18} /> <strong>{focusName ? `${focusName}s dag` : 'Dagen'}</strong></>}
        summary={daySummary}>
        <ul className="list flush flow">
          {allDay.map((o) => <EventRow key={o.key} occ={o} day={d0} byId={byId} />)}
          {pastN > 1 && !showPast && (
            <li key="past" className="tap past-fold" onClick={() => setShowPast(true)}><span className="muted small">✓ {pastN} tidigare idag · visa</span></li>
          )}
          {flow.filter((x) => showPast || pastN < 2 || x.type === 'now' || x.end >= now).map((x) => {
            if (x.type === 'now') return (
              <li key="now" className="now-line" aria-label={`Klockan är ${timeOf(now)}`}><span>{timeOf(now)}</span><i /></li>
            )
            const past = x.end < now
            if (x.type === 'dinner') return (
              <li key="dinner" className={`tl dinner ${past ? 'past' : ''}`}>
                <div className="tl-time"><strong>18:00</strong></div>
                <div className="tl-bar" style={{ background: 'var(--accent)' }} />
                <div className="tl-body tap" onClick={() => setPicking(true)}>
                  <div className="tl-title">🍽 {dinner ? dinner.dish : 'Middag inte bestämd'}</div>
                  <div className="muted small">Middag{toBuy.length > 0 ? ` · ${toBuy.length} varor på listan` : ''}</div>
                </div>
                <button className="chip" onClick={() => setPicking(true)}><Icon name="dice" size={15} /> {dinner ? 'Byt' : 'Tips'}</button>
              </li>
            )
            return <EventRow key={x.occ.key} occ={x.occ} day={d0} byId={byId} className={past ? 'past' : ''} />
          })}
        </ul>
        {allDay.length + flow.filter((x) => x.type !== 'now').length === 0 && <p className="muted small pad">Inget i kalendern idag.</p>}
        {tomorrows.length > 0 && <p className="muted small pad">Imorgon: {tomorrows.map(shortLine).join(', ')}</p>}
      </Fold>}

      {shows('chores') && !choresEmpty && <Fold id="chores" onOpen={() => go('chores')} title={<><Icon name="checks" size={18} /> <strong>Under dagen</strong></>} count={todo.length}
        summary={todo.length === 0 ? <span className="ok">✓ Inget kvar att göra{doneToday.length ? ` · ${doneToday.length} gjorda idag` : ''}</span>
          : <>{todo.length} att göra{late ? <span className="error"> · {late} sena</span> : ''}{doneToday.length ? ` · ${doneToday.length} gjorda` : ''}</>}>
        <ul className="list flush">
          {todo.slice(0, 8).map((c) => (
            <SwipeRow key={c.id} onCheck={() => completeChore(chores, c, me.id)}>
              <span className="check">
                <Check checked={false} onChange={() => completeChore(chores, c, me.id)} label={`Bocka av ${c.title}`} />
                <span>{c.car_id ? '🚗 ' : ''}{c.title}{c.booked_at ? <span className="muted small"> · kl {new Date(c.booked_at).toTimeString().slice(0, 5)}</span> : ''}{c.due_date && c.due_date < t && <span className="error small"> · sen</span>}</span>
              </span>
              <span className="meta">
                {c.stars > 0 && <span className="stars-sm"><Icon name="star" size={14} />{c.stars}</span>}
                <MemberTag member={byId[c.assigned_to]} size={24} />
              </span>
            </SwipeRow>
          ))}
          {doneToday.map((c) => (
            <li key={c.id} className="is-done">
              <span className="check">
                <Check checked onChange={() => chores.update(c.id, { done: false, done_at: null })} label={`Ångra ${c.title}`} />
                <span>{c.title}</span>
              </span>
              <span className="muted small">{[byId[c.done_by || c.assigned_to]?.name, c.stars > 0 && `${c.stars} ⭐`].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
          {todo.length === 0 && doneToday.length === 0 && <li className="muted small">Inga sysslor idag.</li>}
        </ul>
      </Fold>}

      <Soon householdId={householdId} go={go} />

      {shows('shopping') && !shopEmpty && <Fold id="shop" className={shows('meals') && !shopEmpty ? 'half' : ''} onOpen={() => go('shopping')} title={<><Icon name="cart" size={18} /> <strong>Handla</strong></>} count={toBuy.length}
        summary={toBuy.length === 0 ? <span className="ok">✓ Inget att handla</span> : prio.length ? `Prio: ${prio.map((i) => i.name).join(', ')}` : `${toBuy.length} varor på listan`}>
        {toBuy.length === 0 ? <p className="small pad muted">Inget att handla just nu.</p> : prio.length > 0 ? (
          <ul className="prio-list">
            {prio.slice(0, 6).map((i) => <li key={i.id}>{i.name}{i.qty && <span className="muted small"> · {i.qty}</span>}</li>)}
          </ul>
        ) : <p className="small pad">{toBuy.slice(0, 4).map((i) => i.name).join(', ')}</p>}
        {toBuy.length > (prio.length ? Math.min(prio.length, 6) : 4) && <p className="muted small pad">+ {toBuy.length - (prio.length ? Math.min(prio.length, 6) : 4)} till</p>}
        {otherLists.map((l) => <p key={l.id} className="muted small pad">{l.name} · {parseDay(l.for_date).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })}</p>)}
      </Fold>}

      </div>
      </FoldProvider>
      {quiet.length > 0 && <p className="muted small quiet-line">✓ Lugnt idag: {quiet.length > 1 ? `${quiet.slice(0, -1).join(', ')} och ${quiet.at(-1)}` : quiet[0]}</p>}
      <button className="link small arrange-btn" onClick={() => fold.setArranging(!fold.arranging)}>{fold.arranging ? '✓ Klar med ordningen' : '↕ Ändra ordning på rutorna'}</button>

      <QuickAdd householdId={householdId} members={members} me={me} household={household} />
      {shopFor && <ShopForDishes householdId={householdId} me={me} dishes={shopFor.dishes || shopFor} portions={shopFor.portions} onClose={() => setShopFor(null)} />}
      {recipe && <DishView householdId={householdId} dish={recipe} onClose={() => setRecipe(null)} onShop={(d, p) => { setRecipe(null); setShopFor({ dishes: [d], portions: p }) }} />}
      {searching && <SearchSheet householdId={householdId} people={people || members} guests={guests} household={household} go={go} onClose={() => setSearching(false)} />}
      {picking && <Picker day={t} all={allDishes} onPick={setDinner} onClose={() => setPicking(false)} />}
    </section>
  )
}
