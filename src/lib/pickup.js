// Hämta och lämna samt krockar med jobb
import { expandEvents } from './events.js'
import { addDays, iso } from './dates.js'
import { withUs, isHandover, handoverTime } from './custody.js'

const isSchool = (o) => o.category === 'skola' || /^(för)?skola|fritids/i.test(o.title || '')
const hm = (d) => d.toTimeString().slice(0, 5)

// Skolans tider för barnet en dag (första start, sista slut), eller null
export function schoolDay(events, childId, dayStr) {
  const d0 = new Date(dayStr + 'T00:00'), d1 = new Date(d0); d1.setDate(d1.getDate() + 1)
  const occ = expandEvents(events.filter((e) => e.member_id === childId && !e.all_day), d0, d1).filter((o) => o.start >= d0 && isSchool(o))
  if (!occ.length) return null
  const start = occ.reduce((a, o) => (o.start < a ? o.start : a), occ[0].start)
  const end = occ.reduce((a, o) => ((o.end || o.start) > a ? o.end || o.start : a), occ[0].end || occ[0].start)
  return { start, end, startHM: hm(start), endHM: hm(end) }
}

// Jobbar personen vid tidpunkten (Date)?
export function busyAt(events, personId, at) {
  const from = new Date(at.getTime() - 86400000), to = new Date(at.getTime() + 1)
  return expandEvents(events.filter((e) => e.member_id === personId && e.category === 'jobb' && !e.all_day), from, to)
    .some((o) => o.start <= at && (o.end || o.start) > at)
}

// VAB för barnet en dag: vem som vabbar och vilka av lämna/hämta som inte behövs.
// Hämta behövs aldrig (barnet är hemma eller hämtas när VAB börjar). Lämna behövs bara om
// all VAB den dagen börjar efter skolstart, alltså att barnet gick till skolan och hämtades tidigt.
export function vabCover(vab, childId, dayStr, school) {
  const rows = (vab || []).filter((r) => (r.kind || 'vab') === 'vab' && r.child_id === childId && r.day === dayStr)
  if (!rows.length) return null
  const begin = (r) => (r.full_day || !r.start_time ? '00:00' : String(r.start_time).slice(0, 5))
  const first = rows.map(begin).sort()[0]
  const skip = new Set(['hamta'])
  if (!school || first <= school.startHM) skip.add('lamna')
  return { parentIds: [...new Set(rows.map((r) => r.parent_id).filter(Boolean))], skip, from: first === '00:00' ? null : first }
}

// Den fasta veckan för lämna och hämta: { from: dagen den började gälla, barn: { lamna: { '1': person, … }, hamta: { … } } }, 1 = måndag.
// Den gäller inte om personen jobbar just då, eller om någon redan har valts den dagen. Då frågar appen som vanligt.
export function patternPerson(pattern, childId, day, kind, at, events) {
  const id = pattern?.[childId]?.[kind]?.[new Date(`${day}T12:00`).getDay()]
  return id && !busyAt(events, id, at) ? id : null
}
// Den fasta veckan som vanliga rader (samma form som tabellen pickups) för dagarna days
export function patternRows({ pattern, pickups, events, kids, days }) {
  const out = []
  for (const kid of kids) {
    if (!pattern?.[kid.id]) continue
    for (const day of days) {
      const s = schoolDay(events, kid.id, day)
      if (!s) continue
      for (const [kind, at] of [['lamna', s.start], ['hamta', s.end]]) {
        if (pickups.some((p) => p.child_id === kid.id && p.day === day && p.kind === kind)) continue
        const person = patternPerson(pattern, kid.id, day, kind, at, events)
        if (person) out.push({ child_id: kid.id, day, kind, person_id: person, both_parents: false, pattern: true })
      }
    }
  }
  return out
}
// Nästa val när man trycker på en ruta i den fasta veckan: ingen, första föräldern, nästa … och runt igen
export function cyclePattern(pattern, childId, kind, wd, parents) {
  const now = pattern?.[childId]?.[kind]?.[wd] || null
  const next = [null, ...parents.map((p) => p.id)]
  const id = next[(next.indexOf(now) + 1) % next.length]
  const days = { ...(pattern?.[childId]?.[kind] || {}) }
  if (id) days[wd] = id; else delete days[wd]
  return { from: iso(new Date()), ...(pattern || {}), [childId]: { ...(pattern?.[childId] || {}), [kind]: days } }
}

// Varningar för en dag: ingen ledig att lämna/hämta, vald person jobbar, bytet krockar med jobb
export function dayWarnings({ events, kids, parents, pickups, dayStr, here, handover, nameOf, vab }) {
  const out = []
  for (const kid of kids) {
    if (here && !here(kid.id)) continue
    const s = schoolDay(events, kid.id, dayStr)
    if (!s) continue
    const cover = vabCover(vab, kid.id, dayStr, s)
    for (const [kind, at, label] of [['lamna', s.start, 'lämna'], ['hamta', s.end, 'hämta']]) {
      if (cover?.skip.has(kind)) continue
      const p = pickups.find((x) => x.child_id === kid.id && x.day === dayStr && x.kind === kind)
      if (p?.both_parents) {
        const busy = parents.filter((m) => busyAt(events, m.id, at))
        if (busy.length) out.push({ kid, kind, at, text: `Ni ska ${label} ${kid.name} tillsammans kl ${hm(at)} men ${busy.map((m) => m.name).join(' och ')} jobbar då` })
      } else if (p?.person_id) {
        if (busyAt(events, p.person_id, at)) out.push({ kid, kind, at, text: `${nameOf(p.person_id)} ska ${label} ${kid.name} kl ${hm(at)} men jobbar då` })
      } else if (!p?.person_name && parents.length && parents.every((m) => busyAt(events, m.id, at))) {
        out.push({ kid, kind, at, text: `Alla jobbar när ${kid.name} ska ${label}s kl ${hm(at)}` })
      }
    }
  }
  for (const h of handover || []) {
    const busy = parents.filter((m) => busyAt(events, m.id, h.at))
    if (busy.length && busy.length === parents.length) out.push({ kid: h.kid, kind: 'byte', at: h.at, text: `Bytet kl ${hm(h.at)} krockar med jobb för ${busy.map((m) => m.name).join(' och ')}` })
  }
  return out
}

// Förval enligt kalendern: är bara en förälder ledig vid tiden blir det den. Är båda (eller ingen) lediga: null, man väljer själv.
export function freeParent(events, parents, at) {
  const free = parents.filter((m) => !busyAt(events, m.id, at))
  return free.length === 1 ? free[0] : null
}

// Schemakoll vid import: varningar som det nya schemat ger de närmaste 60 dagarna och som inte fanns förut.
// plan kommer från planImport. drop = ska det som saknas i filen tas bort?
export function importWarnings({ existing, plan, drop = true, kids, parents, pickups, pattern, vab, custody, me, from, nameOf, days = 60 }) {
  const gone = new Set(drop ? plan.removed.map((e) => e.id) : [])
  const uids = new Set(plan.rows.map((r) => r.ics_uid))
  const after = [...existing.filter((e) => !gone.has(e.id) && !(e.ics_uid && uids.has(e.ics_uid) && e.household_id === me.household_id)), ...plan.rows.map((r) => ({ id: r.ics_uid, ...r }))]
  const cust = (kid) => (custody || []).find((c) => c.child_id === kid)
  const near = (list, d) => { const a = new Date(`${addDays(d, -2)}T00:00`).toISOString(), b = new Date(`${addDays(d, 2)}T00:00`).toISOString(); return list.filter((e) => e.rrule || (new Date(e.starts_at).toISOString() < b && new Date(e.ends_at || e.starts_at).toISOString() >= a)) }
  const out = []
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i)
    const handover = kids.flatMap((k) => { const c = cust(k.id); return c && isHandover(c, d) ? [{ kid: k, at: new Date(`${d}T${handoverTime(c, d)}`) }] : [] })
    const here = (kid) => { const c = cust(kid); return !c || withUs(c, me.household_id, d, '12:00') }
    const warn = (list) => dayWarnings({ events: near(list, d), kids, parents, pickups: [...pickups, ...patternRows({ pattern, pickups, events: near(list, d), kids, days: [d] })], dayStr: d, here, handover, nameOf, vab })
    const now = warn(after)
    if (!now.length) continue
    const old = new Set(warn(existing).map((w) => w.text))
    for (const w of now) if (!old.has(w.text)) out.push({ day: d, text: w.text })
  }
  return out
}
