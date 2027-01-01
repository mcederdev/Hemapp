// Hemma: hur dagen ligger till för den som kör tåg, för köksskärmen.
// Samma svar som klockan får (mine), kokat ner till ett läge och en beräknad hemkomst.
// Rent och utan nätanrop, så att det går att testa.
import { myArrival } from './live.js'

const MIN = 60_000
const T = (s) => (s ? Date.parse(s) : NaN)
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null)
const clamp = (x) => Math.min(1, Math.max(0, x))
const key = (l) => `${l.train}|${l.date}`

/** Minuter sent till där min del av tåget slutar: verklig ankomst, prognos, annars tågets försening. */
export function legDelay(leg) {
  const a = myArrival(leg)
  if (a && Number.isFinite(T(a.actual))) return Math.round((T(a.actual) - T(a.planned)) / MIN)
  const st = leg?.status
  if (!st || st.state === 'canceled') return 0
  const est = a && Number.isFinite(T(a.estimated)) ? Math.round((T(a.estimated) - T(a.planned)) / MIN) : -Infinity
  const d = Math.max(est, st.delayMinutes || 0)
  return Number.isFinite(d) ? d : 0
}

/** När jag är framme där min del slutar: verklig tid, prognos, annars planerat + försening. */
export function legEta(leg) {
  const a = myArrival(leg)
  if (a && Number.isFinite(T(a.actual))) return T(a.actual)
  if (a && Number.isFinite(T(a.estimated))) return T(a.estimated)
  return T(a?.planned || leg.arr) + Math.max(0, legDelay(leg)) * MIN
}

/** När tåget lämnade stationen där min del börjar (verklig tid, annars planerad). */
function legStart(leg) {
  const s = [...(leg.status?.passedStops || []), ...(leg.status?.stops || [])].find((x) => x.signature === leg.fromSig && x.departure)
  return T(s?.departure?.actual) || T(s?.departure?.planned) || T(leg.dep)
}

/**
 * Läget just nu. mine = svaret från action mine ({ trains, breaks }), span = { start, end } för dagens turer (ISO).
 * state: before, starting, driving, stopped, break, waiting, finishing, done, off (ingen tur).
 * homeAt = turens slut + förseningen på sista tåget (aldrig tidigare än planerat).
 */
export function homeDay(mine, span, now = Date.now()) {
  const legs = [...(mine?.trains || [])].sort((a, b) => T(a.dep) - T(b.dep))
  const breaks = mine?.breaks || []
  const start = T(span?.start), end = T(span?.end)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { state: 'off' }

  const running = legs.filter((l) => l.status?.state !== 'canceled')
  const last = running.at(-1) || null
  const lastLate = last ? Math.max(0, legDelay(last)) : 0
  // Efter sista tåget återstår turens sluttid (t.ex. avslut i depån), som flyttas lika mycket som tåget är sent
  const homeAt = end + lastLate * MIN
  const out = {
    startsAt: iso(start), endsAt: iso(end), homeAt: iso(homeAt), lateMinutes: lastLate,
    legsTotal: running.length, legsDone: running.filter((l) => l.done).length,
    canceled: legs.filter((l) => l.status?.state === 'canceled').map((l) => l.train)
  }
  const trainInfo = (l) => l && {
    train: l.train, from: l.fromName || l.status?.origin || l.from, to: l.toName || l.status?.destination || l.to,
    dep: l.dep, arr: l.arr, eta: iso(legEta(l)), delayMinutes: Math.max(0, legDelay(l)),
    track: [...(l.status?.stops || [])].find((s) => s.signature === l.toSig)?.track || null
  }
  const disruption = (l) => {
    const d = (l?.status?.disruptions || [])[0]
    return d ? (d.placeName || d.place || d.name || null) : null
  }

  if (now < start) return { ...out, state: 'before', next: trainInfo(running[0]) }
  const allDone = running.length > 0 && running.every((l) => l.done || l.status?.state === 'arrived')
  if (!running.length || allDone) {
    if (now < homeAt) return { ...out, state: running.length ? 'finishing' : 'working' }
    return { ...out, state: 'done' }
  }

  // Pågående tåg: rullar eller står vid en station på vägen, och min del är inte klar
  const cur = running.find((l) => !l.done && ['running', 'at_station'].includes(l.status?.state))
  if (cur) {
    const st = cur.status
    const eta = legEta(cur), dep = legStart(cur)
    const stopped = st.state === 'running' && st.speed === 0 && st.where?.kind !== 'at'
    return {
      ...out, state: stopped ? 'stopped' : 'driving', train: trainInfo(cur),
      place: st.where?.name || null, placeKind: st.where?.kind || null,
      nextStop: st.next ? { name: st.next.name, at: st.next.arrival?.estimated || st.next.arrival?.planned || null } : null,
      progress: Number.isFinite(eta) && eta > dep ? clamp((now - dep) / (eta - dep)) : null,
      disruption: disruption(cur)
    }
  }

  // Mellan tåg: nästa tåg som inte har gått
  const next = running.find((l) => !l.done && l.status?.state !== 'arrived')
  const prev = running[running.indexOf(next) - 1] || null
  const nextLate = Math.max(0, next?.status?.delayMinutes || 0)
  const brk = breaks.find((b) => b.next === key(next))
  if (brk && now >= T(brk.showFrom || brk.start)) {
    const planned = Math.round((T(brk.leaveAt) - T(brk.start)) / MIN)
    const shorter = Math.max(0, brk.lateMinutes || 0)
    return {
      ...out, state: 'break', next: trainInfo(next), place: prev?.toName || next?.fromName || null,
      break: {
        kind: brk.kind, plannedMinutes: planned, shorterBy: shorter,
        // Nästa tåg är sent: jag går senare, så rasten blir längre
        longerBy: nextLate, until: iso(T(brk.leaveAt) + nextLate * MIN), plannedUntil: brk.leaveAt,
        progress: clamp((now - T(brk.showFrom || brk.start)) / (T(brk.leaveAt) + nextLate * MIN - T(brk.showFrom || brk.start)))
      }
    }
  }
  return { ...out, state: prev ? 'waiting' : 'starting', next: trainInfo(next), place: prev?.toName || next?.fromName || null, disruption: disruption(next) }
}

/** Dagens turer för en medlem: tidigaste start och senaste slut, som ISO. */
export function tourSpan(events, date, localDay) {
  const mine = events.filter((e) => e.ends_at && localDay(new Date(e.starts_at)) <= date && localDay(new Date(e.ends_at)) >= date)
  if (!mine.length) return null
  return {
    start: mine.map((e) => e.starts_at).sort()[0],
    end: mine.map((e) => e.ends_at).sort().at(-1),
    titles: [...new Set(mine.map((e) => e.title))]
  }
}
