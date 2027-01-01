// Del 3: vad servern ska pusha till klockan för ett tåg. Ren logik utan nätverk, testas i tests/min-tur-push.test.js.
//
// Fyra sorters notiser:
//  1. "Hässleholm C om 6 min · spår 3" före varje uppehåll, 5–6 min före ankomst och hellre 6 än 4.
//     Ankomsten räknas från den senaste platsen tåget passerade (se arrivalEta). Trafikverkets prognos används
//     bara när tåget inte har rapporterats på ett tag, den ligger ofta flera minuter fel åt båda håll.
//  2. Nytt spår vid ett uppehåll som är kvar.
//  3. Tåget har tappat mer än 5 minuter sedan förra förseningsnotisen (eller sedan servern först såg tåget).
//  4. En större störning längre fram på sträckan som tåget hinner fram till (status.disruptions, major).
// Varje notis har en nyckel så att den bara skickas en gång.

import { servedRows, trackOf } from './live.js'

const MIN = 60_000
const T = (s) => (s ? Date.parse(s) : NaN)
const actualOf = (r) => T(r.TimeAtLocationWithSeconds || r.TimeAtLocation)
const plannedOf = (r) => T(r.AdvertisedTimeAtLocation)
const estimatedOf = (r) => T(r.EstimatedTimeAtLocation)
const isArrival = (r) => r.ActivityType === 'Ankomst'

// Servern kollar en gång i minuten. Notisen går vid den kollen där det är högst 6,5 min kvar, så att den hamnar 5,5–6,5
// min före beräknad ankomst: tåg kör ofta in upp till en minut på slutet, och den ska aldrig bli senare än 5 min.
const FIRE_AT = 6.5 * MIN
const STALE_PASSAGE = 15 * MIN       // äldre rapport än så: tåget står kanske still, då gäller prognosen
const MAX_GAIN = MIN                 // så mycket snabbare än tidtabellen får gårdagens tåg göra beräkningen
const DELAY_STEP = 6                 // minuter: förseningsnotis först när tåget tappat mer än 5 min

const EXCHANGE = { boarding: 'endast påstigande', alighting: 'endast avstigande' }

const hm = (ms) => (Number.isFinite(ms) ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms)) : '')

/**
 * När tåget är framme, räknat från den senaste platsen det passerade: tidtabell + förseningen där.
 * Var samma tåg snabbare därifrån dagen innan (tidtabellen har luft före många stationer) dras skillnaden av, högst 1 min.
 * Har tåget stått så länge att det borde ha rapporterats på nästa plats växer förseningen.
 * → { eta, from } där from är 'passage', 'prognos' eller 'tidtabell'
 */
export function arrivalEta(all, arr, { now, delay = 0, before = null } = {}) {
  const planned = plannedOf(arr), estimate = estimatedOf(arr)
  const passed = all.filter((r) => Number.isFinite(actualOf(r)) && plannedOf(r) < planned)
    .reduce((a, b) => (a && actualOf(a) > actualOf(b) ? a : b), null)
  if (passed && (now - actualOf(passed) < STALE_PASSAGE || !Number.isFinite(estimate))) {
    const following = all.slice(all.indexOf(passed) + 1).find((r) => !Number.isFinite(actualOf(r)) && !r.Canceled)
    const late = Math.max(actualOf(passed) - plannedOf(passed), following ? now - plannedOf(following) : -Infinity)
    const same = (x) => before?.find((r) => r.LocationSignature === x.LocationSignature && r.ActivityType === x.ActivityType)
    const from = same(passed), to = same(arr)
    const gain = from && to ? (planned - plannedOf(passed)) - (actualOf(to) - actualOf(from)) : 0
    return { eta: planned + late - (gain > 0 ? Math.min(gain, MAX_GAIN) : 0), from: 'passage' }
  }
  if (Number.isFinite(estimate)) return { eta: estimate, from: 'prognos' }
  return { eta: planned + delay * MIN, from: 'tidtabell' }
}

export const stopKey = (run, arr) => `stop|${run.train}|${run.date}|${arr.LocationSignature}|${plannedOf(arr)}`

/**
 * Lägger samma ankomsttid och notisnyckel på uppehållen i status, så att klockan kan lägga notisen själv. Den kommer
 * även när Apples push dröjer (536 i Linköping 1/1 2027: skickad 14:48, framme 14:51).
 * handled: nycklar som servern redan har skickat eller jag har tryckt OK på. De får ingen påminnelse på klockan.
 */
export function addReminders(status, run, { now = Date.now(), before = null, handled = null } = {}) {
  if (!['running', 'at_station', 'not_departed'].includes(status.state)) return status
  const arrivals = servedRows(run.rows).filter((r) => isArrival(r) && !r.Canceled && !Number.isFinite(actualOf(r)) && Number.isFinite(plannedOf(r)))
  for (const s of [...(status.stops || []), status.next]) {
    const arr = s?.arrival && arrivals.find((r) => r.LocationSignature === s.signature && plannedOf(r) === T(s.arrival.planned))
    if (arr && !handled?.has(stopKey(run, arr))) s.reminder = { key: stopKey(run, arr), eta: new Date(arrivalEta(run.rows, arr, { now, delay: status.delayMinutes || 0, before }).eta).toISOString() }
  }
  return status
}

const REPEAT_KINDS = new Set(['stop', 'track'])  // upprepas tills jag trycker OK
const REPEAT_MAX = 3, REPEAT_EVERY = 55_000      // högst 3 gånger, cirka en gång i minuten
const ARMED_DRIFT = 10 * MIN                     // tåget har stått länge sedan klockan lade sin notis: då behövs en ny

/**
 * Ska servern skicka notisen? Bara en av servern och klockan ansvarar för ett uppehåll, så att det inte blir dubbelt:
 * har klockan meddelat att den har lagt notisen själv (state.armed: nyckel → ankomsten den räknade med) är servern tyst.
 */
export function shouldPush(state, a, now = Date.now()) {
  const s = state.sent?.[a.key], prev = typeof s === 'number' ? { at: s, n: 1, last: s } : s
  const armed = state.armed?.[a.key]
  if (armed != null && !(a.why?.eta > armed + ARMED_DRIFT)) return false
  if (!prev) return !(state.acked?.[a.key] && armed == null)
  return !state.acked?.[a.key] && REPEAT_KINDS.has(a.kind) && prev.n < REPEAT_MAX && now - prev.last >= REPEAT_EVERY
}

/** Apple sparar inte en notis längre än så här om klockan saknar nät. En upprepning som kommer sent är bara en dubblett. */
export const expiresIn = (a, first) => (a.kind !== 'stop' ? 600 : first ? Math.max(30, Math.round(((a.why?.eta ?? 0) - Date.now()) / 1000)) : 30)

/**
 * Notiser för ett tåg just nu.
 * run: körningen från groupRuns/pickRun (alla rader, också driftplatser)
 * status: trainStatus(run, …)
 * opts: { before (samma tågs rader dagen innan), fromSig, toSig (min del av tåget, annars hela), memory: { delay, tracks } från förra gången, now, name(sig) }
 * → { alerts: [{ key, kind, title, body }], memory }
 */
export function pushAlerts(run, status, opts = {}) {
  const now = opts.now ?? Date.now()
  const memory = { delay: opts.memory?.delay ?? null, tracks: { ...(opts.memory?.tracks || {}) } }
  const alerts = []
  if (!run || !status) return { alerts, memory }
  const live = ['running', 'at_station', 'not_departed'].includes(status.state)
  const all = run.rows
  const id = `${run.train}|${run.date}`
  const delay = status.delayMinutes || 0
  const name = (sig) => opts.name?.(sig) || status.stops?.find((s) => s.signature === sig)?.name || sig

  // Min del av tåget: från påstigningen till och med avstigningen
  const rows = servedRows(all)
  let start = 0, end = rows.length - 1
  if (opts.fromSig) { const i = rows.findIndex((r) => r.LocationSignature === opts.fromSig && !isArrival(r)); if (i >= 0) start = i }
  if (opts.toSig) { const i = rows.findIndex((r, k) => k > start && r.LocationSignature === opts.toSig && isArrival(r)); if (i >= 0) end = i }
  const mine = rows.slice(start, end + 1)

  // 1. Påminnelse före varje ankomst som är kvar
  if (live) {
    for (const arr of mine) {
      if (!isArrival(arr) || arr.Canceled || Number.isFinite(actualOf(arr))) continue
      const planned = plannedOf(arr)
      if (!Number.isFinite(planned)) continue
      const { eta, from } = arrivalEta(all, arr, { now, delay, before: opts.before })
      const fire = eta - now <= FIRE_AT
      const left = Math.round((eta - now) / MIN)
      if (!fire || left < 1 || left > 15) continue
      const dep = rows.find((r) => r.LocationSignature === arr.LocationSignature && !isArrival(r) && plannedOf(r) >= planned)
      const track = trackOf(arr) || (dep && !dep.Canceled ? trackOf(dep) : null)
      const stop = status.stops?.find((s) => s.signature === arr.LocationSignature)
      const exchange = stop?.exchange
      const short = stop?.platform?.short ? `kort plattform ${stop.platform.length} m` : null
      alerts.push({
        key: stopKey(run, arr), kind: 'stop',
        // Sparas med notisen, så att det går att se efteråt varför den kom när den kom
        why: { eta, from, estimate: Number.isFinite(estimatedOf(arr)) ? estimatedOf(arr) : null },
        title: `${name(arr.LocationSignature)} om ${left} min`,
        subtitle: [`Tåg ${run.train}`, track ? `spår ${track}` : null].filter(Boolean).join(' · '),
        // Bara påstigning: ankomsten är ungefärlig, så avgången står i texten
        body: [exchange === 'boarding' && dep ? `Avgång ${hm(plannedOf(dep))}` : `Ankomst ${hm(eta)}`, track ? `spår ${track}` : null, EXCHANGE[exchange], short].filter(Boolean).join(' · ')
      })
    }
  }

  // Störning längre fram på min del av tåget. En gång per störning och tåg.
  if (live) for (const d of status.disruptions || []) {
    if (!d.major) continue
    alerts.push({
      key: `event|${id}|${d.id}`, kind: 'disruption', title: d.title, subtitle: `Tåg ${run.train} · ${d.place}`,
      body: [`Tåg ${run.train} når ${d.place} ${hm(T(d.eta))}`, d.until ? `väntas klart ${hm(T(d.until))}` : null].filter(Boolean).join(' · ')
    })
  }

  // 2. Nytt spår vid ett uppehåll som är kvar (också där jag stiger på)
  for (const r of mine) {
    const track = trackOf(r)
    if (!track || Number.isFinite(actualOf(r)) || r.Canceled) continue
    const k = `${r.LocationSignature}|${r.ActivityType}`
    const before = memory.tracks[k]
    memory.tracks[k] = track
    if (live && before && before !== track) {
      alerts.push({
        key: `track|${id}|${k}|${track}`, kind: 'track',
        title: `Nytt spår ${track} i ${name(r.LocationSignature)}`,
        subtitle: `Tåg ${run.train} · spår ${track}`,
        body: `Tåg ${run.train} · ${isArrival(r) ? 'ankomst' : 'avgång'} ${hm(plannedOf(r))} · var spår ${before}`
      })
    }
  }

  // 3. Tåget har tappat mer än 5 minuter sedan förra förseningsnotisen
  if (live) {
    if (memory.delay == null) memory.delay = delay
    else if (delay >= memory.delay + DELAY_STEP && delay >= DELAY_STEP) {
      const next = status.next
      alerts.push({
        key: `delay|${id}|${delay}`, kind: 'delay',
        title: `Tåg ${run.train} nu ${delay} min sent`,
        subtitle: `Tåg ${run.train}`,
        body: next ? `${next.name} ${hm(T(next.arrival?.estimated || next.departure?.estimated) || (T(next.arrival?.planned || next.departure?.planned) + delay * MIN))}` : (status.reasons?.[0] || '')
      })
      memory.delay = delay
    } else if (delay < memory.delay) memory.delay = delay
  }

  return { alerts, memory }
}
