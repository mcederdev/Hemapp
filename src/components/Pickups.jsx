import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useTable } from '../useTable'
import { today, addDays, prettyDay } from '../lib/dates'
import { schoolDay, dayWarnings, freeParent, busyAt, vabCover, patternRows, cyclePattern } from '../lib/pickup'
import { has049 } from '../lib/features'
import { withUs, isHandover, handoverTime } from '../lib/custody'
import { MemberTag } from './MemberPicker'
import Hint from './Hint'
import Sheet from './Sheet'
import { isTest } from '../lib/testmode'
import Fold from './Fold'
import { useNow } from '../lib/useNow'

// "Juhani är hemma, Magnus vabbar" eller "hämtas 11:00, Magnus vabbar"
const vabText = (kid, v) => `${v.skip.has('lamna') ? `${kid.name} är hemma` : `${kid.name} hämtas ${v.from}`}${v.names.length ? `, ${v.names.join(' och ')} vabbar` : ' (VAB)'}`

const dayName = (d, t) => (d === t ? 'Idag' : d === addDays(t, 1) ? 'Imorgon' : prettyDay(d))

// Räknar ut dagarna: skoltider, vem som lämnar/hämtar (valt eller förvalt enligt kalendern) och varningar
export function usePlan({ householdId, members, people, me, custody, events, household, count, start }) {
  const pickups = useTable('pickups', householdId, 'day')
  const vab = useTable('vab_days', householdId, 'day')
  const t = today()
  const kids = members.filter((m) => m.role === 'child')
  const parents = members.filter((m) => m.role !== 'child' && m.household_id === me.household_id)
  const byId = Object.fromEntries((people || members).map((m) => [m.id, m]))
  const cust = (kid) => (custody || []).find((c) => c.child_id === kid)
  const hereOn = (d) => (kid) => { const c = cust(kid); return !c || withUs(c, me.household_id, d, '12:00') }
  const dates = Array.from({ length: count }, (_, i) => addDays(start || t, i))
  const fixed = patternRows({ pattern: household?.pickup_pattern, pickups: pickups.rows, events, kids, days: dates })
  const who = (kid, day, kind) => pickups.rows.find((x) => x.child_id === kid.id && x.day === day && x.kind === kind)

  const days = dates.map((d) => {
    const handover = kids.flatMap((k) => { const c = cust(k.id); return c && isHandover(c, d) ? [{ kid: k, at: new Date(`${d}T${handoverTime(c, d)}`) }] : [] })
    const rows = kids.filter((k) => hereOn(d)(k.id)).map((k) => { const s = schoolDay(events, k.id, d); return { kid: k, s, cover: s && vabCover(vab.rows, k.id, d, s) } }).filter((x) => x.s).map(({ kid, s, cover }) => ({
      kid,
      vab: cover && { ...cover, names: cover.parentIds.map((id) => byId[id]?.name).filter(Boolean) },
      slots: [['lamna', 'Lämna', s.startHM, s.start], ['hamta', 'Hämta', s.endHM, s.end]].filter(([kind]) => !cover?.skip.has(kind)).map(([kind, label, time, at]) => {
        const p = who(kid, d, kind) || fixed.find((x) => x.child_id === kid.id && x.day === d && x.kind === kind)
        const auto = !p ? freeParent(events, parents, at) : null
        const both = !!p?.both_parents
        const person = both ? null : p?.person_id ? byId[p.person_id] : auto
        return { kind, label, time, at, p, fixed: !!p?.pattern, auto, both, person, name: both ? 'Båda' : p?.person_name || person?.name || null }
      })
    }))
    const warnings = dayWarnings({ events, kids, parents, pickups: [...pickups.rows, ...fixed], dayStr: d, here: hereOn(d), handover, nameOf: (id) => byId[id]?.name || 'Någon', vab: vab.rows })
    return { d, rows, warnings }
  })

  const set = async (pick, person) => {
    const { kid, day, kind } = pick
    const existing = who(kid, day, kind)
    const v = person === 'both' ? { person_id: null, person_name: null, both_parents: true }
      : person === null ? { person_id: null, person_name: null, both_parents: false }
      : typeof person === 'string' ? { person_id: null, person_name: person, both_parents: false }
      : { person_id: person.id, person_name: person.name, both_parents: false }
    if (existing) await pickups.update(existing.id, v)
    else await pickups.insert({ child_id: kid.id, day, kind, ...v })
  }
  return { t, days, kids, parents, byId, set }
}

// Den fasta veckan sparas som gjord när dagen har varit, så att statistiken stämmer även om veckan ändras senare.
// Databasen har högst en rad per barn, dag och sort, så det gör inget om två telefoner gör det samtidigt.
function useKeepFixed(props) {
  const { household, householdId } = props
  const from = household?.pickup_pattern?.from
  const { days } = usePlan({ ...props, start: addDays(today(), -7), count: 7 })
  const rows = from ? days.filter(({ d }) => d >= from).flatMap(({ d, rows }) => rows.flatMap(({ kid, slots }) => slots.filter((s) => s.fixed).map((s) => ({ household_id: householdId, child_id: kid.id, day: d, kind: s.kind, person_id: s.p.person_id, person_name: s.person?.name || null })))) : []
  const key = rows.map((r) => r.child_id + r.day + r.kind).join()
  useEffect(() => {
    if (key && navigator.onLine && !isTest()) supabase.from('pickups').upsert(rows, { onConflict: 'child_id,day,kind', ignoreDuplicates: true }).then(() => {}, () => {})
  }, [key])
}

// På Idag: vad du själv ska göra, varningar och hur många tider som saknar någon
export default function Pickups(props) {
  const { me, go } = props
  const { t, days, parents, set } = usePlan({ ...props, count: 7 })
  useKeepFixed(props)
  const [pick, setPick] = useState(null)
  // Tider som redan har passerat frågar vi inte om och varnar inte för
  const now = useNow()
  const ahead = (x) => x.at > now
  const soon = days.slice(0, 2)
  const mine = soon.flatMap(({ d, rows }) => rows.flatMap(({ kid, slots }) => slots.filter((s) => ahead(s) && (s.both || s.person?.id === me.id && !s.p?.person_name || s.p?.person_id === me.id)).map((s) => ({ d, kid, s }))))
  const warnings = soon.flatMap(({ d, warnings }) => warnings.filter(ahead).map((w) => ({ d, w })))
  const open = days.flatMap(({ d, rows }) => rows.flatMap(({ kid, slots }) => slots.filter((s) => ahead(s) && !s.name && !s.p).map((s) => ({ d, kid, s }))))
  const openSoon = open.filter((x) => x.d <= addDays(t, 1))
  if (!mine.length && !warnings.length && !open.length) return null
  return (
    <Fold id="pickups" className="pickups" onOpen={() => go('pickups')} title={<strong>🚸 Lämna och hämta</strong>} count={open.length}
      summary={<>{mine.length ? mine.slice(0, 2).map(({ d, kid, s }) => `${s.both ? 'Ni' : 'Du'} ${s.kind === 'lamna' ? 'lämnar' : 'hämtar'} ${kid.name} ${dayName(d, t).toLowerCase()} ${s.time}`).join(' · ') : ''}
        {warnings.length > 0 && <span className="error">{mine.length ? ' · ' : ''}⚠️ {warnings.length} varning{warnings.length > 1 ? 'ar' : ''}</span>}
        {open.length > 0 && <span>{mine.length || warnings.length ? ' · ' : ''}{open.length} saknar någon</span>}</>}>
      <div className="pk-day">
      {mine.map(({ d, kid, s }) => (
        <div key={d + kid.id + s.kind} className="pk-mine"><MemberTag member={kid} size={22} /><span><strong>{s.both ? 'Ni' : 'Du'} {s.kind === 'lamna' ? 'lämnar' : 'hämtar'} {kid.name}{s.both ? ' tillsammans' : ''}</strong> {dayName(d, t).toLowerCase()} kl {s.time}{s.auto ? <span className="muted small"> · enligt kalendern</span> : s.fixed ? <span className="muted small"> · fast vecka</span> : ''}</span></div>
      ))}
      {warnings.map(({ d, w }, i) => <p key={i} className="warn-line">⚠️ {dayName(d, t)}: {w.text}</p>)}
      {/* En fråga i taget: nästa dyker upp när den här är besvarad */}
      {openSoon.slice(0, 1).map(({ d, kid, s }) => (
        <button key={d + kid.id + s.kind} className="pk-open" onClick={() => setPick({ kid, day: d, kind: s.kind, label: s.label, time: s.time, at: s.at })}>
          <span>Vem {s.kind === 'lamna' ? 'lämnar' : 'hämtar'} {kid.name} {dayName(d, t).toLowerCase()} kl {s.time}?</span><span className="chip">Välj</span>
        </button>
      ))}
      {open.length > Math.min(openSoon.length, 1) && <button className="link small" onClick={() => go('pickups')}>{open.length - Math.min(openSoon.length, 1)} {open.length - Math.min(openSoon.length, 1) === 1 ? 'till' : 'fler tider'} den här veckan saknar någon →</button>}
      </div>
      {pick && <PickSheet pick={pick} t={t} {...props} parents={parents} onPick={async (p) => { await set(pick, p); setPick(null) }} onClose={() => setPick(null)} />}
    </Fold>
  )
}

// Egen sida: hela veckan
export function PickupsPage(props) {
  const events = useTable('events', props.householdId, 'starts_at')
  const p = { ...props, events: events.rows }
  const { t, days, kids, parents, set } = usePlan({ ...p, count: 14 })
  const [fixing, setFixing] = useState(false)
  const [pick, setPick] = useState(null)
  const now = useNow()
  const shown = days.filter((x) => x.rows.length || x.warnings.some((w) => w.at > now))
  return (
    <section>
      <h2 className="page-title">Lämna och hämta</h2>
      <Hint id="pickups">Tiderna kommer från barnets skola i kalendern. Är bara en av er ledig enligt kalendern väljs den. Annars väljer ni själva.</Hint>
      {has049(props.household) && kids.length > 0 && parents.length > 0 && <button className="wide pk-fixed" onClick={() => setFixing(true)}>🔁 Fast vecka{Object.values(props.household.pickup_pattern || {}).some((k) => Object.values(k).some((d) => Object.keys(d).length)) ? '' : ': vem brukar lämna och hämta?'}</button>}
      {fixing && <PatternSheet kids={kids} parents={parents} household={props.household} households={props.households} onClose={() => setFixing(false)} />}
      {shown.length === 0 && <p className="muted">Ingen skola inlagd de närmaste två veckorna. Lägg in barnets skoltider i kalendern (t.ex. "Skola" varje vardag) så dyker de upp här.</p>}
      {shown.map(({ d, rows, warnings }) => (
        <div key={d} className="card compact pickups"><div className="pk-day">
          <div className="muted small cap"><strong>{dayName(d, t)}</strong></div>
          {warnings.filter((w) => w.at > now).map((w, i) => <p key={i} className="warn-line">⚠️ {w.text}</p>)}
          {rows.map(({ kid, slots, vab }) => (
            <div key={kid.id} className="pk-row">
              <MemberTag member={kid} size={24} />
              {vab && <span className="muted small">🤒 {vabText(kid, vab)}</span>}
              {slots.map((s) => (
                <button key={s.kind} className={`pk-btn ${s.both || s.p?.person_name || s.p?.person_id ? 'set' : s.auto ? 'auto' : ''}`} onClick={() => setPick({ kid, day: d, kind: s.kind, label: s.label, time: s.time, at: s.at })}>
                  <span className="muted small">{s.label} {s.time}{s.auto ? ' · ledig' : s.fixed ? ' · fast' : ''}</span>
                  <span className="pk-who">{s.both ? parents.map((m) => <MemberTag key={m.id} member={m} size={20} />) : s.person ? <MemberTag member={s.person} size={20} /> : null}{s.name || 'Vem?'}</span>
                </button>
              ))}
            </div>
          ))}
        </div></div>
      ))}
      {pick && <PickSheet pick={pick} t={t} {...p} parents={parents} onPick={async (x) => { await set(pick, x); setPick(null) }} onClose={() => setPick(null)} />}
    </section>
  )
}

const WEEK = [[1, 'Mån'], [2, 'Tis'], [3, 'Ons'], [4, 'Tor'], [5, 'Fre']]
// Fast vecka: ett rutnät med vem som brukar lämna och hämta. Varje tryck byter person och sparas direkt.
function PatternSheet({ kids, parents, household, households, onClose }) {
  const pattern = household.pickup_pattern || {}
  return (
    <Sheet title="Fast vecka" onClose={onClose}>
      <div className="stack">
        <p className="muted small">Tryck på en ruta för att byta person. Appen frågar sedan bara när den som brukar jobbar just då. Du kan alltid välja någon annan för en enstaka dag.</p>
        {kids.map((kid) => (
          <div key={kid.id} className="pk-grid" role="group" aria-label={kid.name}>
            <span className="row"><MemberTag member={kid} size={24} /></span>
            {WEEK.map(([wd, name]) => <span key={wd} className="muted small center-text">{name}</span>)}
            {[['lamna', 'Lämna'], ['hamta', 'Hämta']].map(([kind, label]) => [
              <span key={kind} className="small">{label}</span>,
              ...WEEK.map(([wd, name]) => {
                const m = parents.find((x) => x.id === pattern[kid.id]?.[kind]?.[wd])
                return (
                  <button key={kind + wd} className={`pk-cell ${m ? 'set' : ''}`} aria-label={`${label} ${kid.name} ${name}: ${m?.name || 'ingen fast'}`}
                    onClick={() => households.update(household.id, { pickup_pattern: cyclePattern(pattern, kid.id, kind, wd, parents) })}>
                    {m ? <MemberTag key={m.id} member={m} size={28} /> : '–'}
                  </button>
                )
              })
            ])}
          </div>
        ))}
        <button className="primary" onClick={onClose}>Klar</button>
      </div>
    </Sheet>
  )
}

export function PickSheet({ pick, t, members, people, parents, events, onPick, onClose }) {
  const adults = (people || members).filter((m) => m.role !== 'child')
  return (
    <Sheet title={`${pick.label} ${pick.kid.name} ${dayName(pick.day, t).toLowerCase()} kl ${pick.time}`} onClose={onClose}>
      <div className="stack">
        {adults.map((m) => (
          <button key={m.id} className="row" onClick={() => onPick(m)}><MemberTag member={m} size={26} /> {m.name}{m.linked ? <span className="muted small"> · {m.household_name}</span> : ''}
            {parents.some((x) => x.id === m.id) && <span className={`small ${busyAt(events, m.id, pick.at) ? 'error' : 'ok'}`} style={{ marginLeft: 'auto' }}>{busyAt(events, m.id, pick.at) ? 'jobbar' : 'ledig'}</span>}</button>
        ))}
        {parents.length >= 2 && (
          <button className="row" onClick={() => onPick('both')}>{parents.map((m) => <MemberTag key={m.id} member={m} size={26} />)} Båda
            {parents.some((x) => busyAt(events, x.id, pick.at)) && <span className="small error" style={{ marginLeft: 'auto' }}>någon jobbar</span>}</button>
        )}
        <button onClick={() => { const n = prompt('Vem? (t.ex. Mormor, Kompisens pappa)'); if (n?.trim()) onPick(n.trim()) }}>Någon annan…</button>
        <button className="link" onClick={() => onPick(null)}>Ingen bestämd</button>
      </div>
    </Sheet>
  )
}
