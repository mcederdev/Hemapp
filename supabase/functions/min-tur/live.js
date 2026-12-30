// Räknar ut var ett tåg är, nästa uppehåll, spår, försening och orsak ur Trafikverkets svar.
// Ren logik utan nätverk, så att den går att testa med påhittade svar (tests/min-tur.test.js).
// Klockan och webben visar bara det som kommer härifrån.
//
// Trafikverket utelämnar fält som inte gäller (Speed, Deviation, EstimatedTimeAtLocation …),
// så allt läses med ?. och saknade värden blir null.

const MIN = 60_000

export const T = (s) => (s ? Date.parse(s) : NaN)
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null)
const actualOf = (r) => T(r.TimeAtLocationWithSeconds || r.TimeAtLocation)
const plannedOf = (r) => T(r.AdvertisedTimeAtLocation)
const estimatedOf = (r) => T(r.EstimatedTimeAtLocation)
// Teknisk tid (tågets egen tidtabell), kan vara senare än den annonserade. Läggs på av servern när Trafikverket har den.
const technicalOf = (r) => T(r.TechnicalDateTime)
const isArrival = (r) => r.ActivityType === 'Ankomst'
// Driftplatser utan resandeutbyte (t.ex. Mellby, Vätteryd) kommer med Advertised: false. De visas inte som uppehåll,
// men deras tider säger var tåget senast passerade.
const advertised = (r) => r.Advertised !== false
const day = (s) => String(s || '').slice(0, 10)
const minutes = (ms) => Math.trunc(ms / MIN)

// "Spårändrat" betyder ändrat spår. Resten av listan är upplysningar, inte orsaker till en försening.
const TRACK_CHANGE = /^spårändr/i
const NOT_CAUSE = /^(spårändr|buss|hpl|ne term|kort tåg|kortare tåg|vagn|ej |ingen |prel|inställ|servering|bistro|obokad|extratåg|tåget går|avgår|ankommer|byte|plattform|reserverade|plats)/i
const descriptions = (r) => (r.Deviation || []).map((d) => d?.Description).filter(Boolean)
export const trackChanged = (r) => descriptions(r).some((d) => TRACK_CHANGE.test(d))
const causes = (r) => descriptions(r).filter((d) => !NOT_CAUSE.test(d))

/** "POINT (13.0 55.6)" → { lon, lat } */
export function parsePoint(text) {
  const m = /\(\s*(-?[\d.]+)\s+(-?[\d.]+)/.exec(text || '')
  return m ? { lon: Number(m[1]), lat: Number(m[2]) } : null
}

// En körning = samma tågnummer, samma avgångsdag och samma informationsägare.
// Samma nummer kan finnas hos flera bolag (t.ex. pendeltåg), och nattåg har gårdagens avgångsdag.
export function groupRuns(rows) {
  const runs = new Map()
  const passages = []
  for (const r of rows || []) {
    if ((r.TypeOfTraffic || []).some((t) => /buss|taxi/i.test(t?.Description || ''))) continue
    if (!advertised(r)) { passages.push(r); continue }
    const key = `${r.AdvertisedTrainIdent}|${day(r.ScheduledDepartureDateTime)}|${r.InformationOwner || ''}`
    if (!runs.has(key)) runs.set(key, [])
    runs.get(key).push(r)
  }
  // Driftplatserna saknar ibland informationsägare: de hamnar i körningen med samma tåg och dag vars tider de ligger inom
  for (const r of passages) {
    const t = plannedOf(r)
    const hit = [...runs.entries()].find(([k, list]) => k.startsWith(`${r.AdvertisedTrainIdent}|${day(r.ScheduledDepartureDateTime)}|`)
      && (!r.InformationOwner || k.endsWith(`|${r.InformationOwner}`))
      && t >= Math.min(...list.map(plannedOf)) && t <= Math.max(...list.map(plannedOf)))
    if (hit) hit[1].push(r)
  }
  return [...runs.entries()].map(([key, list]) => {
    list.sort((a, b) => plannedOf(a) - plannedOf(b) || (isArrival(a) ? -1 : 1))
    return { key, train: list[0].AdvertisedTrainIdent, date: day(list[0].ScheduledDepartureDateTime), owner: list[0].InformationOwner || null, rows: list }
  }).sort((a, b) => plannedOf(a.rows[0]) - plannedOf(b.rows[0]))
}

/**
 * Raderna där tåget stannar för resande. Vid ett uppehåll för bara påstigande (Lund norrut från Malmö) är bara avgången
 * annonserad, och för bara avstigande (Södertälje mot Stockholm) bara ankomsten. Den andra raden ligger då bland
 * driftplatserna (Advertised false) och tas med här, så att uppehållet får både ankomst och avgång.
 */
export function servedRows(all) {
  const rows = all.filter(advertised)
  const extra = new Set()
  rows.forEach((r, i) => {
    const arr = isArrival(r), other = rows[arr ? i + 1 : i - 1]
    if (!other || (other.LocationSignature === r.LocationSignature && isArrival(other) !== arr)) return   // första, sista eller helt uppehåll
    const hit = all.find((x) => !advertised(x) && x.LocationSignature === r.LocationSignature && isArrival(x) !== arr
      && (arr ? plannedOf(x) >= plannedOf(r) : plannedOf(x) <= plannedOf(r)) && Math.abs(plannedOf(x) - plannedOf(r)) <= 60 * MIN)
    if (hit) extra.add(hit)
  })
  return extra.size ? all.filter((r) => advertised(r) || extra.has(r)) : rows
}

const lastActualIndex = (rows) => { let li = -1; rows.forEach((r, i) => { if (Number.isFinite(actualOf(r))) li = i }); return li }
const finished = (rows) => { const li = lastActualIndex(rows); return li >= 0 && !rows.slice(li + 1).some((r) => !r.Canceled) }

/**
 * Väljer rätt körning.
 * want.date: avgångsdag enligt min tur. want.owner: t.ex. 'SJ' (föredras om den finns).
 * want.dep: planerad avgång 'YYYY-MM-DDTHH:MM' (lokal tid) från turen, väljer körningen med en avgång nära den tiden.
 * Utan önskemål: den som är ute nu, annars nästa, annars den senaste (som MittTag.swift).
 */
export function pickRun(runs, want = {}, now = Date.now()) {
  let list = runs
  if (want.date) list = list.filter((r) => r.date === want.date)
  if (want.owner) {
    const own = list.filter((r) => String(r.owner || '').toUpperCase().includes(want.owner.toUpperCase()))
    if (own.length) list = own
  }
  if (!list.length) return null
  if (want.dep) {
    const [d, hm] = want.dep.split('T')
    const score = (run) => Math.min(...run.rows.filter((r) => advertised(r) && !isArrival(r) && day(r.AdvertisedTimeAtLocation) === d)
      .map((r) => Math.abs(localMinutes(r.AdvertisedTimeAtLocation) - toMinutes(hm))), Infinity)
    const best = [...list].sort((a, b) => score(a) - score(b))[0]
    if (score(best) <= 10) return best
  }
  if (list.length === 1) return list[0]
  const open = list.filter((r) => !finished(r.rows) && (plannedOf(r.rows.at(-1)) > now - 6 * 3_600_000))
  return open.find((r) => lastActualIndex(r.rows) >= 0) || open[0] || list.at(-1)
}
const toMinutes = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
// Klockslaget som det står i Trafikverkets svar (svensk tid med tidszon), utan omräkning
const localMinutes = (s) => toMinutes(String(s).slice(11, 16))

// Uppehållen i ordning, där ankomst och avgång på samma station blir ett uppehåll
function stopsOf(rows, name) {
  const out = []
  for (const r of rows) {
    const last = out.at(-1)
    const part = { planned: iso(plannedOf(r)), estimated: iso(estimatedOf(r)), actual: iso(actualOf(r)), technical: iso(technicalOf(r)), canceled: !!r.Canceled }
    if (last && last.signature === r.LocationSignature && !isArrival(r) && !last.departure) {
      last.departure = part
      if (r.TrackAtLocation) last.track = r.TrackAtLocation
      last.trackChanged = last.trackChanged || trackChanged(r)
      last.canceled = last.canceled && !!r.Canceled
      last.rows.push(r)
      continue
    }
    out.push({
      signature: r.LocationSignature, name: name(r.LocationSignature),
      arrival: isArrival(r) ? part : null, departure: isArrival(r) ? null : part,
      track: r.TrackAtLocation || null, trackChanged: trackChanged(r), canceled: !!r.Canceled, rows: [r]
    })
  }
  out.forEach((s, i) => {
    const arr = s.rows.some((r) => isArrival(r) && advertised(r)), dep = s.rows.some((r) => !isArrival(r) && advertised(r))
    if (dep && !arr && i > 0) s.exchange = 'boarding'                    // endast påstigande
    else if (arr && !dep && i < out.length - 1) s.exchange = 'alighting' // endast avstigande
  })
  return out
}
const publicStop = ({ rows, ...s }) => s

/** Närmaste station till en punkt, för "Vid Alvesta". Tåget kan vara var som helst mellan stationerna. */
export function nearestStation(point, stations) {
  if (!point) return null
  const k = Math.cos(point.lat * Math.PI / 180)
  let best = null, bestD = Infinity
  for (const [signature, s] of Object.entries(stations || {})) {
    if (s.lon == null || s.lat == null) continue
    const d = Math.hypot((s.lon - point.lon) * k, s.lat - point.lat)
    if (d < bestD) { bestD = d; best = { signature, name: s.name } }
  }
  return best
}

/**
 * Tågets senaste position, om den är färsk. Vissa tåg har fel klocka (ett låg 27 s före),
 * så TimeStamp jämförs med ModifiedTime (UTC): ligger TimeStamp efter ModifiedTime används ModifiedTime.
 */
export function positionInfo(pos, stations, now, maxAgeMs = 10 * MIN) {
  if (!pos || pos.Deleted) return null
  const stamp = T(pos.TimeStamp), modified = T(pos.ModifiedTime)
  let at = Number.isFinite(stamp) ? stamp : modified
  let skew = 0
  if (Number.isFinite(stamp) && Number.isFinite(modified) && stamp > modified) { skew = Math.round((stamp - modified) / 1000); at = modified }
  if (!Number.isFinite(at) || now - at > maxAgeMs) return null
  const point = parsePoint(pos.Position?.WGS84)
  const near = nearestStation(point, stations)
  return {
    at: iso(at), clockSkewSeconds: skew, speed: Number.isFinite(pos.Speed) ? pos.Speed : null,
    bearing: Number.isFinite(pos.Bearing) ? pos.Bearing : null,
    point, nearest: near
  }
}

// RailwayEvent: EndDateTime 1900-01-01 betyder okänd sluttid, alltså pågående
const eventEnd = (e, start) => { const en = T(e.EndDateTime); return !Number.isFinite(en) || en < Date.UTC(1950, 0, 1) ? Infinity : Math.max(en, start) }
const eventPlaces = (e) => (e.SelectedSection || []).flatMap((q) => [q?.FromLocation?.Signature, q?.ToLocation?.Signature, ...(q?.IntermediateLocation || []).map((i) => i?.Signature)]).filter(Boolean)

/**
 * Möjliga orsaker: händelser (utan tågnummer) på en plats där tåget tappade tid, vid ungefär samma tid.
 * Kan gälla ett annat tåg, därför alltid "möjlig orsak".
 */
export function possibleReasons(rows, li, next, delay, events, now, codeText) {
  if (delay < 3) return []
  const lost = []
  let prev = 0, ps = null, pt = null
  for (const r of rows.slice(0, li + 1)) {
    const t = actualOf(r)
    if (!Number.isFinite(t)) continue
    const d = minutes(t - plannedOf(r))
    if (ps === null && d >= 2 && rows[0] !== r) prev = d
    else if (d - prev >= 2) lost.push({ a: ps || r.LocationSignature, b: r.LocationSignature, from: pt || plannedOf(r), to: t })
    prev = d; ps = r.LocationSignature; pt = t
  }
  if (next && li >= 0 && delay - prev >= 2) lost.push({ a: rows[li].LocationSignature, b: next.LocationSignature, from: actualOf(rows[li]), to: now })
  if (li < 0 && rows[0]) lost.push({ a: rows[0].LocationSignature, b: rows[0].LocationSignature, from: plannedOf(rows[0]), to: now })
  const found = new Map()
  for (const l of lost) for (const e of events || []) {
    if (e.Deleted || !e.ReasonCode) continue
    const s = T(e.StartDateTime)
    if (!Number.isFinite(s)) continue
    const en = eventEnd(e, s)
    const hit = eventPlaces(e).find((p) => p === l.a || p === l.b)
    if (!hit) continue
    const ref = hit === l.b ? l.to : l.from
    if (s > ref + 10 * MIN || en < ref - 30 * MIN) continue
    const id = e.EventId || `${e.ReasonCode}|${s}|${hit}`
    if (!found.has(id)) found.set(id, { code: e.ReasonCode, text: codeText(e.ReasonCode), place: hit, at: iso(s), off: Math.abs(ref - s) })
  }
  return [...found.values()].sort((a, b) => a.off - b.off).map(({ off, ...x }) => x)
}

/**
 * Hela svaret för ett tåg.
 * ctx = { stations: { SIG: { name, lon, lat } }, codes: { KOD: text }, events: RailwayEvent[], now: ms }
 */
export function trainStatus(run, position, ctx) {
  const now = ctx.now ?? Date.now()
  const name = (sig) => ctx.stations?.[sig]?.name || sig
  const codeText = (c) => ctx.codes?.[c] || GROUP[String(c || '')[0]] || 'Okänd orsakskod'
  const all = run.rows
  const rows = servedRows(all)
  const stops = stopsOf(rows, name)
  const li = lastActualIndex(rows)
  const last = li >= 0 ? rows[li] : null
  const rest = rows.slice(li + 1).filter((r) => !r.Canceled)
  const allCanceled = rows.every((r) => r.Canceled)
  const ends = [...(rows.at(-1)?.ToLocation || rows[0]?.ToLocation || [])].sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0)).map((l) => l.LocationName)
  const starts = [...(rows[0]?.FromLocation || [])].sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0)).map((l) => l.LocationName)
  const pos = positionInfo(position, ctx.stations, now)
  // Senaste passagen över huvud taget, också vid driftplatser som inte annonseras
  const passed = all.filter((r) => Number.isFinite(actualOf(r))).sort((a, b) => actualOf(a) - actualOf(b)).at(-1) || null

  let state
  if (allCanceled || (!rest.length && li < 0 && rows.some((r) => r.Canceled))) state = 'canceled'
  else if (!last) state = 'not_departed'
  // Trafikverket har bara svenska stationer: lämnade tåget den sista (t.ex. Hyllie mot Köpenhamn) kör det fortfarande
  // (men efter 90 minuter utan ny uppgift räknas det som framme)
  else if (!rest.length && !isArrival(last) && !rows.slice(li + 1).some((r) => r.Canceled)) state = now - actualOf(last) < 90 * MIN ? 'running' : 'arrived'
  else if (!rest.length) state = rows.slice(li + 1).some((r) => r.Canceled) && !isArrival(last) ? 'canceled' : 'arrived'
  else if (isArrival(last) && !isArrival(rest[0]) && rest[0].LocationSignature === last.LocationSignature) state = 'at_station'
  else state = 'running'

  // Försening: senaste verkliga tid, nästa prognos, och om tåget redan borde ha varit vid nästa uppehåll
  const first = rest[0]
  let ms = last ? actualOf(last) - plannedOf(last) : 0
  if (last && passed && actualOf(passed) > actualOf(last) && Number.isFinite(plannedOf(passed))) ms = actualOf(passed) - plannedOf(passed)
  if (state === 'not_departed' && first) {
    if (Number.isFinite(estimatedOf(first))) ms = estimatedOf(first) - plannedOf(first)
    if (now > plannedOf(first)) ms = Math.max(ms, now - plannedOf(first))
  }
  if ((state === 'running' || state === 'at_station') && first) {
    if (Number.isFinite(estimatedOf(first))) ms = Math.max(ms, estimatedOf(first) - plannedOf(first))
    ms = Math.max(ms, now - plannedOf(first))
  }
  const delay = state === 'canceled' ? 0 : minutes(ms)

  // Uppehåll som är kvar. Nästa uppehåll = nästa ankomst (eller avgången om tåget inte har gått).
  const doneRows = new Set(rows.slice(0, li + 1))
  const upcoming = stops.filter((s) => s.rows.some((r) => !doneRows.has(r)))
  let next = null, nextKind = null
  if (state === 'not_departed') { next = upcoming.find((s) => !s.canceled) || null; nextKind = 'departure' }
  else if (state === 'running' || state === 'at_station') {
    next = upcoming.find((s) => !s.canceled && (s.arrival || s.exchange) && !s.rows.every((r) => doneRows.has(r)) && s.signature !== (state === 'at_station' ? last.LocationSignature : null)) || null
    nextKind = 'arrival'
  }
  const here = state === 'at_station' ? stops.find((s) => s.rows.includes(last)) : null

  // Annonserad orsak: kommande uppehåll först, annars där den senast fanns
  let reasons = [...new Set(rest.flatMap(causes))]
  for (let i = li; i >= 0 && !reasons.length; i--) reasons = causes(rows[i])
  if (!reasons.length && li < 0) reasons = [...new Set(rows.flatMap(causes))]

  let where = null
  if (state === 'at_station') where = { kind: 'at', signature: last.LocationSignature, name: name(last.LocationSignature) }
  else if (state === 'running' && passed && !advertised(passed) && actualOf(passed) > actualOf(last)) {
    where = { kind: 'passed', signature: passed.LocationSignature, name: name(passed.LocationSignature), at: iso(actualOf(passed)), delayMinutes: Number.isFinite(plannedOf(passed)) ? minutes(actualOf(passed) - plannedOf(passed)) : null }
  }
  else if (state === 'running' && pos?.nearest) where = { kind: 'near', ...pos.nearest }
  else if (state === 'running') where = { kind: 'left', signature: last.LocationSignature, name: name(last.LocationSignature), at: iso(actualOf(last)) }
  else if (state === 'arrived') where = { kind: 'arrived', signature: last.LocationSignature, name: name(last.LocationSignature), at: iso(actualOf(last)) }
  else if (state === 'not_departed' && first) where = { kind: 'origin', signature: first.LocationSignature, name: name(first.LocationSignature) }

  return {
    train: run.train, date: run.date, owner: run.owner,
    origin: starts.map(name).join(', ') || name(rows[0]?.LocationSignature),
    destination: ends.map(name).join(', ') || name(rows.at(-1)?.LocationSignature),
    startsAt: iso(plannedOf(rows[0])), endsAt: iso(plannedOf(rows.at(-1))),
    state, where,
    lastReport: last ? { signature: last.LocationSignature, name: name(last.LocationSignature), activity: isArrival(last) ? 'arrival' : 'departure', at: iso(actualOf(last)) } : null,
    speed: state === 'running' || state === 'at_station' ? pos?.speed ?? null : null,
    positionAt: pos?.at ?? null, clockSkewSeconds: pos?.clockSkewSeconds ?? 0,
    here: here ? publicStop(here) : null,
    next: next ? { ...publicStop(next), kind: nextKind } : null,
    stops: upcoming.map(publicStop),
    // Uppehåll som tåget redan har lämnat, i ordning (klockan visar dem gråa ovanför de kommande)
    passedStops: stops.filter((s) => !upcoming.includes(s)).map(publicStop),
    delayMinutes: delay,
    partlyCanceled: !allCanceled && rows.some((r) => r.Canceled),
    // Tåget har lämnat sista stationen Trafikverket känner till (utlandet), så mer kommer inte
    beyondData: !rest.length && !!last && !isArrival(last) && state !== 'canceled',
    reasons,
    possibleReasons: state === 'canceled' || state === 'arrived' ? [] : possibleReasons(rows, li, rest.find((r) => r.LocationSignature !== last?.LocationSignature) || rest[0], delay, ctx.events, now, codeText),
    fetchedAt: iso(ctx.fetchedAt ?? now)
  }
}

// Huvudgrupper i Trafikverkets orsakskoder, när koden saknar egen text
const GROUP = { D: 'Driftledning', F: 'Följdorsak', I: 'Infrastruktur', J: 'Järnvägsföretag', O: 'Olyckor och yttre faktorer', Y: 'Ytterligare utredning' }

/** Turen: 'none', 'active' (current = pågående eller nästa tåg) eller 'done'.
 *  done på ett tåg = jag har kommit fram dit min del slutar, även om tåget kör vidare. */
export function tourState(legs) {
  if (!legs.length) return { state: 'none', current: null }
  const st = (l) => (l.done ? 'arrived' : l.status?.state)
  let current = legs.findIndex((l) => st(l) === 'running' || st(l) === 'at_station')
  if (current < 0) current = legs.findIndex((l) => !['arrived', 'canceled'].includes(st(l)))
  if (current < 0) return { state: 'done', current: legs.length - 1 }
  return { state: 'active', current }
}

/** Ankomsten där min del av tåget slutar: { planned, estimated, actual } eller null */
export function myArrival(leg) {
  if (!leg?.toSig || !leg.status) return null
  return [...(leg.status.passedStops || []), ...(leg.status.stops || [])].findLast((s) => s.signature === leg.toSig && s.arrival)?.arrival || null
}

// ---- Raster ----
const REST = new Set(['betald_rast', 'kvartstid', 'obetalt'])
const PAUSE = new Set([...REST, 'disp'])
const BREAK_MIN = 10, BREAK_MAX = 6 * 60   // kortare märks inte, längre är en överliggning

/** Raster i turen som följs av ett tåg. Tider i minuter från startdagens midnatt.
 *  leave = rastens slut, alltså när jag måste gå (gångtiden kommer efter rasten i turregistret). */
export function tourBreaks(plan) {
  if (!plan?.segments?.length) return []
  const day0 = Date.parse(plan.segments[0].day + 'T12:00:00Z')
  const segs = plan.segments.map((s) => {
    const off = Math.round((Date.parse(s.day + 'T12:00:00Z') - day0) / 86_400_000) * 1440
    return { ...s, a: off + s.s, b: off + s.e }
  }).sort((x, y) => x.a - y.a)
  const groups = []
  for (const s of segs) {
    if (!PAUSE.has(s.type)) continue
    const last = groups.at(-1)
    if (last && s.a <= last.leave) { last.leave = Math.max(last.leave, s.b); last.rest ||= REST.has(s.type) }
    else groups.push({ start: s.a, leave: s.b, rest: REST.has(s.type) })
  }
  const trains = segs.filter((s) => s.type === 'tag' && s.train)
  return groups.filter((g) => g.leave - g.start >= BREAK_MIN && g.leave - g.start <= BREAK_MAX).flatMap((g) => {
    const next = trains.find((t) => t.a >= g.leave)
    if (!next) return []
    const prev = trains.findLast((t) => t.b <= g.start)
    return [{ kind: g.rest ? 'rast' : 'disp', day: plan.segments[0].day, start: g.start, leave: g.leave,
      prev: prev ? { train: prev.train, day: prev.day } : null, next: { train: next.train, day: next.day, dep: next.a } }]
  })
}

/** När rasten börjar på riktigt. Kom jag in sent flyttas starten, men aldrig tiden då jag måste gå.
 *  showFrom = när klockan byter till rastvyn: vid min ankomst, annars när rasten borde ha börjat. */
export function breakTimes(brk, prevLeg) {
  const start = T(brk.start), leave = T(brk.leaveAt)
  const arr = myArrival(prevLeg)
  const actual = T(arr?.actual), planned = T(arr?.planned)
  let ms = 0
  if (Number.isFinite(actual)) ms = actual - planned
  else if (arr) ms = Math.max(T(arr.estimated) - planned || 0, (prevLeg.status.delayMinutes || 0) * MIN)
  const late = Math.min(Math.max(0, minutes(ms)), minutes(leave - start))
  return { lateMinutes: late, showFrom: iso(Number.isFinite(actual) ? actual : start + late * MIN) }
}

/**
 * Min del av tåget i turen. Turregistret har egna stationskoder (MC, LP, DK.KH), så stationen letas upp
 * i Trafikverkets svar på tiden: avgången och ankomsten som ligger inom 3 minuter från turens tider.
 * leg = { from, to, depLocal: 'YYYY-MM-DDTHH:MM', arrLocal }. Ger { fromName, toName, fromSig, toSig }.
 */
export function legEnds(run, leg, stations) {
  const served = run ? servedRows(run.rows) : []
  const byTime = (kind, local) => {
    if (!run || !local) return null
    const [d, hm] = local.split('T')
    return served
      .filter((r) => r.ActivityType === kind && day(r.AdvertisedTimeAtLocation) === d)
      .map((r) => ({ r, diff: Math.abs(localMinutes(r.AdvertisedTimeAtLocation) - toMinutes(hm)) }))
      .filter((x) => x.diff <= 3).sort((a, b) => a.diff - b.diff)[0]?.r || null
  }
  const lookup = (code) => {
    if (!code) return null
    const hit = Object.entries(stations || {}).find(([sig]) => sig.toUpperCase() === code.toUpperCase())
    return hit ? hit[1].name : code
  }
  const dep = byTime('Avgang', leg.depLocal), arr = byTime('Ankomst', leg.arrLocal)
  return {
    fromSig: dep?.LocationSignature ?? null, toSig: arr?.LocationSignature ?? null,
    fromName: dep ? stations?.[dep.LocationSignature]?.name || dep.LocationSignature : lookup(leg.from),
    toName: arr ? stations?.[arr.LocationSignature]?.name || arr.LocationSignature : lookup(leg.to)
  }
}
