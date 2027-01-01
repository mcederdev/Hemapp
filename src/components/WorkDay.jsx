import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'

// Köksskärmen: hur dagen ligger till för den i hushållet som kör tåg (turregister finns).
// Servern (min-tur, action home) räknar ut läget; här visas det som en rad överst, lik en liveaktivitet på telefonen.
// Bara det egna hushållet: servern svarar inte för andra hushåll, så den andra vårdnadshavaren ser aldrig något.

const hm = (s) => (s ? new Date(s).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) : '')
const dayWord = (s, now) => {
  if (!s) return ''
  const d = new Date(s), n = new Date(now)
  const diff = Math.round((new Date(d.toDateString()) - new Date(n.toDateString())) / 86400000)
  return diff === 1 ? 'i morgon ' : diff > 1 ? d.toLocaleDateString('sv-SE', { weekday: 'long' }) + ' ' : ''
}
const mins = (n) => (n >= 60 ? `${Math.floor(n / 60)} h ${n % 60 ? `${n % 60} min` : ''}`.trim() : `${n} min`)

/** Texterna för ett läge. Ren funktion, så att den går att testa. */
export function workLines(p, name, now = Date.now()) {
  const late = (d) => (d > 0 ? `+${d} min` : 'I tid')
  const tone = (d) => (d >= 1 ? 'late' : 'ok')
  const ends = p.lateMinutes > 0 ? `Slutar ca ${dayWord(p.homeAt, now)}${hm(p.homeAt)}` : `Slutar ${dayWord(p.endsAt, now)}${hm(p.endsAt)}`
  const base = { name, ends, endsLate: p.lateMinutes > 0 ? `${p.lateMinutes} min sent` : null, progress: null, note: null }
  switch (p.state) {
    case 'before': return { ...base, top: 'Jobbar i dag', head: `Börjar ${dayWord(p.startsAt, now)}${hm(p.startsAt)}`,
      sub: p.next ? `Första tåget ${p.next.train} kl ${hm(p.next.dep)} från ${p.next.from}` : null, pill: null }
    case 'starting': return { ...base, top: p.next ? `Tåg ${p.next.train}` : 'Jobbar', head: 'Har börjat jobba',
      sub: p.next ? `Kör ${p.next.train} från ${p.next.from} kl ${hm(p.next.dep)}` : null, pill: p.next?.delayMinutes ? { text: late(p.next.delayMinutes), tone: 'late' } : null }
    case 'driving': case 'stopped': {
      const tr = p.train
      const head = p.state === 'stopped' ? `Står still${p.place ? ` vid ${p.place}` : ''}` : `Kör mot ${tr.to}`
      return { ...base, top: `Tåg ${tr.train}`, head,
        sub: `Framme ${hm(tr.eta)}${tr.track ? ` · Spår ${tr.track}` : ''}${p.state === 'stopped' ? ` i ${tr.to}` : ''}`,
        pill: p.state === 'stopped' ? { text: tr.delayMinutes > 0 ? `Står still · +${tr.delayMinutes}` : 'Står still', tone: 'stop' } : { text: late(tr.delayMinutes), tone: tone(tr.delayMinutes) },
        progress: p.progress, from: tr.from, to: tr.to,
        note: p.disruption ? `Störning vid ${p.disruption}` : null }
    }
    case 'break': {
      const b = p.break
      const bits = []
      if (b.shorterBy > 0) bits.push(`Rasten blev ${b.shorterBy} min kortare, tåget in var sent`)
      if (b.longerBy > 0) bits.push(`Tåg ${p.next.train} är ${b.longerBy} min sent, så rasten blir längre`)
      return { ...base, top: `Rast · ${mins(b.plannedMinutes)}`, head: `Rast${p.place ? ` i ${p.place}` : ''}`,
        sub: `Till ${hm(b.until)} · sedan tåg ${p.next.train} mot ${p.next.to}`,
        pill: b.longerBy > 0 ? { text: `+${b.longerBy} min rast`, tone: 'ok' } : b.shorterBy > 0 ? { text: `−${b.shorterBy} min rast`, tone: 'late' } : { text: 'Rast', tone: 'rest' },
        progress: b.progress, note: bits.join('. ') || null }
    }
    case 'waiting': return { ...base, top: `Tåg ${p.next.train}`, head: `Väntar${p.place ? ` i ${p.place}` : ''}`,
      sub: `Nästa tåg ${p.next.train} kl ${hm(p.next.dep)} mot ${p.next.to}`,
      pill: p.next.delayMinutes > 0 ? { text: late(p.next.delayMinutes), tone: 'late' } : null, note: p.disruption ? `Störning vid ${p.disruption}` : null }
    case 'finishing': case 'working': return { ...base, top: 'Jobbar', head: p.state === 'finishing' ? 'Sista tåget är framme' : 'Jobbar', sub: null,
      pill: p.lateMinutes > 0 ? { text: `+${p.lateMinutes} min`, tone: 'late' } : null }
    case 'done': return { ...base, top: 'Klar', head: 'Klar för dagen', sub: null, ends: `Slutade ${hm(p.homeAt)}`, endsLate: null, pill: null }
    default: return null
  }
}

// Demo för förhandsvisningen: ?tab=kitchen&kokdemo=kor | stopp | rast | fore | vantar | klar (tom = av)
const DEMO_BASE = (now) => {
  const at = (min) => new Date(now + min * 60000).toISOString()
  return { startsAt: at(-300), endsAt: at(150), homeAt: at(150), lateMinutes: 0, legsTotal: 3, legsDone: 1, canceled: [], tours: ['536'], _at: at }
}
export function demoPerson(kind, memberId, now = Date.now()) {
  const b = DEMO_BASE(now), at = b._at
  delete b._at
  const train = (late = 0) => ({ train: '536', from: 'Hässleholm C', to: 'Stockholm C', dep: at(-140), arr: at(55), eta: at(55 + late), delayMinutes: late, track: '18b' })
  const by = {
    kor: { ...b, state: 'driving', train: train(0), place: 'Norrköping C', progress: 0.72 },
    stopp: { ...b, state: 'stopped', train: train(14), place: 'Katrineholm C', progress: 0.55, lateMinutes: 14, homeAt: at(164), disruption: 'Flemingsberg' },
    rast: { ...b, state: 'break', place: 'Linköping C', next: train(9), break: { kind: 'rast', plannedMinutes: 52, shorterBy: 6, longerBy: 9, until: at(31), plannedUntil: at(22), progress: 0.4 } },
    fore: { ...b, startsAt: at(80), endsAt: at(560), homeAt: at(560), state: 'before', next: { ...train(0), dep: at(108), from: 'Malmö C' } },
    vantar: { ...b, state: 'waiting', place: 'Malmö C', next: { ...train(0), dep: at(25), from: 'Malmö C' } },
    klar: { ...b, state: 'done', homeAt: at(-20) }
  }
  return by[kind] ? { member_id: memberId, ...by[kind] } : null
}

const ACTIVE = new Set(['starting', 'driving', 'stopped', 'break', 'waiting', 'finishing', 'working'])

/** Hämtar läget. Var 30:e sekund medan någon jobbar, annars var 5:e minut. */
export function useWorkDay(householdId, memberIds) {
  const demo = (() => { try { return sessionStorage.getItem('kokdemo') || null } catch { return null } })()
  const [people, setPeople] = useState([])
  const timer = useRef(null)
  useEffect(() => {
    let stop = false
    if (demo) { setPeople([demoPerson(demo, memberIds[0])].filter(Boolean)); return }
    const load = async () => {
      let next = 300000
      try {
        const { data, error } = await supabase.functions.invoke('min-tur', { body: { action: 'home', household_id: householdId } })
        if (!error && data?.people && !stop) {
          setPeople(data.people)
          if (data.people.some((p) => ACTIVE.has(p.state))) next = 30000
        }
      } catch { /* inget nät: visa det senaste */ }
      if (!stop) timer.current = setTimeout(load, next)
    }
    load()
    return () => { stop = true; clearTimeout(timer.current) }
  }, [householdId, demo, demo && memberIds[0]]) // eslint-disable-line react-hooks/exhaustive-deps
  return people
}

/** Ska raden visas? Bara på en arbetsdag, och till två timmar efter att turen slutade. */
export const showPerson = (p, now = Date.now()) => p && p.state !== 'off' && !(p.state === 'done' && now - Date.parse(p.homeAt) > 2 * 3600000)

// En rad per person som jobbar i dag
export default function WorkDay({ people, byId, now }) {
  const shown = people.filter((p) => showPerson(p, +now))
  if (!shown.length) return null
  return <div className="k-work-list">{shown.map((p) => <WorkCard key={p.member_id} p={p} member={byId[p.member_id]} now={now} />)}</div>
}

function WorkCard({ p, member, now }) {
  const l = workLines(p, member?.name || 'Jobbet', +now)
  // Kort puls när läget byter (t.ex. från kör till rast), så att det syns från andra sidan köket
  const [flash, setFlash] = useState(false)
  const prev = useRef(p.state)
  useEffect(() => {
    if (prev.current !== p.state) { setFlash(true); const t = setTimeout(() => setFlash(false), 700); prev.current = p.state; return () => clearTimeout(t) }
  }, [p.state])
  if (!l) return null
  return (
    <section className={`k-work k-work-${p.state} ${flash ? 'flash' : ''}`} aria-live="polite">
      <div className="kw-top">
        <span className="kw-who"><TrainIcon /><strong>{l.name}</strong><span className="kw-sep">·</span>{l.top}</span>
        {l.pill && <span className={`kw-pill ${l.pill.tone}`}>{l.pill.text}</span>}
      </div>
      <div className="kw-main">
        <div className="kw-head" key={l.head}>{l.head}</div>
        <div className="kw-ends">
          <strong>{l.ends}</strong>
          {l.endsLate && <small>{l.endsLate}</small>}
        </div>
      </div>
      {l.sub && <div className="kw-sub">{l.sub}</div>}
      {l.progress != null && (
        <div className="kw-bar" role="progressbar" aria-valuenow={Math.round(l.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <i className="kw-dot start" /><span style={{ '--p': l.progress }} /><i className="kw-dot end" />
        </div>
      )}
      {l.note && <div className="kw-note">{l.note}</div>}
    </section>
  )
}

const TrainIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="3" width="14" height="14" rx="3" /><path d="M5 11h14M9 21l-2-3M15 21l2-3" /><circle cx="9" cy="14" r=".8" fill="currentColor" /><circle cx="15" cy="14" r=".8" fill="currentColor" />
  </svg>
)

/** En rad för nattläget: bara när någon fortfarande jobbar. */
export function nightLine(people, byId, now = Date.now()) {
  const p = people.find((x) => ACTIVE.has(x.state))
  if (!p) return null
  const l = workLines(p, byId[p.member_id]?.name || 'Jobbet', now)
  return `${l.name}: ${l.head}${l.pill?.text && l.pill.text !== 'I tid' ? ` (${l.pill.text})` : ''} · ${l.ends.toLowerCase()}`
}
