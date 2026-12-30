// Del 3: vad servern ska pusha till klockan för ett tåg. Ren logik utan nätverk, testas i tests/min-tur-push.test.js.
//
// Fyra sorters notiser:
//  1. "Hässleholm C om 5 min · spår 3" före varje uppehåll, alltid när ankomsten är 5 min bort.
//     Ankomsten räknas från passagen av en driftplats 4–8 min före uppehållet när tåget har passerat den
//     (t.ex. Mellby 19:12 före Hässleholm 19:18: passagetid + 6 min), annars från Trafikverkets prognos
//     eller tidtabell + försening.
//  2. Nytt spår vid ett uppehåll som är kvar.
//  3. Tåget har tappat mer än 5 minuter sedan förra förseningsnotisen (eller sedan servern först såg tåget).
//  4. En större störning längre fram på sträckan som tåget hinner fram till (status.disruptions, major).
// Varje notis har en nyckel så att den bara skickas en gång.

import { servedRows } from './live.js'

const MIN = 60_000
const T = (s) => (s ? Date.parse(s) : NaN)
const actualOf = (r) => T(r.TimeAtLocationWithSeconds || r.TimeAtLocation)
const plannedOf = (r) => T(r.AdvertisedTimeAtLocation)
const estimatedOf = (r) => T(r.EstimatedTimeAtLocation)
const isArrival = (r) => r.ActivityType === 'Ankomst'

export const LEAD_MIN = 5            // påminnelse så här många minuter före ankomst
const TRIGGER_FROM = 8 * MIN         // passage 4–8 min före ankomst ger säkrare ankomsttid
const TRIGGER_TO = 4 * MIN
const TRIGGER_IDEAL = 6 * MIN
const STALE_PASSAGE = 15 * MIN       // en passage äldre än så skickar ingen notis (då har klockan redan fått veta)
const DELAY_STEP = 6                 // minuter: förseningsnotis först när tåget tappat mer än 5 min

const EXCHANGE = { boarding: 'endast påstigande', alighting: 'endast avstigande' }

const hm = (ms) => (Number.isFinite(ms) ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms)) : '')

/** Driftplatsen eller stationen som passeras 4–8 min före ankomsten (helst 6), före ankomstraden i körningen */
export function triggerFor(allRows, arrRow) {
  const planned = plannedOf(arrRow)
  const idx = allRows.indexOf(arrRow)
  const before = allRows.slice(0, idx < 0 ? allRows.length : idx)
    .filter((r) => r.LocationSignature !== arrRow.LocationSignature && Number.isFinite(plannedOf(r)))
    .map((r) => ({ r, gap: planned - plannedOf(r) }))
    .filter((x) => x.gap >= TRIGGER_TO && x.gap <= TRIGGER_FROM)
  before.sort((a, b) => Math.abs(a.gap - TRIGGER_IDEAL) - Math.abs(b.gap - TRIGGER_IDEAL) || a.gap - b.gap)
  return before[0] || null
}

/**
 * Notiser för ett tåg just nu.
 * run: körningen från groupRuns/pickRun (alla rader, också driftplatser)
 * status: trainStatus(run, …)
 * opts: { fromSig, toSig (min del av tåget, annars hela), memory: { delay, tracks } från förra gången, now, name(sig) }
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
      let eta = Number.isFinite(estimatedOf(arr)) ? estimatedOf(arr) : planned + delay * MIN
      // Har tåget passerat driftplatsen före uppehållet räknas ankomsten därifrån (säkrare).
      // Notisen kommer ändå alltid 5 min före: ligger punkten 8 min bort väntar den 3 min.
      const trig = triggerFor(all, arr)
      const passedAt = trig ? actualOf(trig.r) : NaN
      if (Number.isFinite(passedAt) && now - passedAt < STALE_PASSAGE) eta = passedAt + trig.gap
      const fire = eta - now <= LEAD_MIN * MIN + 30_000
      const left = Math.round((eta - now) / MIN)
      if (!fire || left < 1 || left > 15) continue
      const dep = rows.find((r) => r.LocationSignature === arr.LocationSignature && !isArrival(r) && plannedOf(r) >= planned)
      const track = arr.TrackAtLocation || dep?.TrackAtLocation
      const exchange = status.stops?.find((s) => s.signature === arr.LocationSignature)?.exchange
      alerts.push({
        key: `stop|${id}|${arr.LocationSignature}|${planned}`, kind: 'stop',
        title: `${name(arr.LocationSignature)} om ${left} min`,
        subtitle: [`Tåg ${run.train}`, track ? `spår ${track}` : null].filter(Boolean).join(' · '),
        // Bara påstigning: ankomsten är ungefärlig, så avgången står i texten
        body: [exchange === 'boarding' && dep ? `Avgång ${hm(plannedOf(dep))}` : `Ankomst ${hm(eta)}`, track ? `spår ${track}` : null, EXCHANGE[exchange]].filter(Boolean).join(' · ')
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
    const track = r.TrackAtLocation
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
