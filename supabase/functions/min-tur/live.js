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
/** Spåret på en rad, eller null. Trafikverket skriver "X" när det inte finns något spår, t.ex. på en inställd avgång. */
export const trackOf = (r) => {
  const t = String(r?.TrackAtLocation ?? '').trim()
  return t && !/^[x\-–?]$/i.test(t) ? t : null
}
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
 * annonserad, och för bara avstigande (Södertälje mot Stockholm) bara ankomsten. Den andra raden kommer med
 * Advertised false, men först när den är rapporterad (sett 2026-12-30). Innan dess läggs en ungefärlig ankomst till,
 * en minut före avgången, så att uppehållet syns som nästa och får sin påminnelse.
 */
const BOARDING_DWELL = MIN
export function servedRows(all) {
  const rows = all.filter(advertised)
  const extra = new Set(), guessed = new Map()
  rows.forEach((r, i) => {
    const arr = isArrival(r), other = rows[arr ? i + 1 : i - 1]
    if (!other || (other.LocationSignature === r.LocationSignature && isArrival(other) !== arr)) return   // första, sista eller helt uppehåll
    const hit = all.find((x) => !advertised(x) && x.LocationSignature === r.LocationSignature && isArrival(x) !== arr
      && (arr ? plannedOf(x) >= plannedOf(r) : plannedOf(x) <= plannedOf(r)) && Math.abs(plannedOf(x) - plannedOf(r)) <= 60 * MIN)
    if (hit) extra.add(hit)
    else if (!arr && !Number.isFinite(actualOf(r)) && other.LocationSignature !== r.LocationSignature) guessed.set(r, {
      ...r, ActivityType: 'Ankomst', Advertised: false, approx: true, Deviation: undefined, TechnicalDateTime: undefined,
      AdvertisedTimeAtLocation: iso(plannedOf(r) - BOARDING_DWELL),
      EstimatedTimeAtLocation: Number.isFinite(estimatedOf(r)) ? iso(estimatedOf(r) - BOARDING_DWELL) : undefined
    })
  })
  if (!extra.size && !guessed.size) return rows
  return all.filter((r) => advertised(r) || extra.has(r)).flatMap((r) => (guessed.has(r) ? [guessed.get(r), r] : [r]))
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
      // Avgångens spår gäller, utom när avgången är inställd och ankomsten redan har ett spår
      // (539 i Malmö 2027-01-01: ankomst spår 6, inställd avgång mot Köpenhamn med spår "X")
      const t = trackOf(r)
      if (t && !(r.Canceled && last.track)) last.track = t
      last.trackChanged = last.trackChanged || trackChanged(r)
      last.canceled = last.canceled && !!r.Canceled
      last.rows.push(r)
      continue
    }
    out.push({
      signature: r.LocationSignature, name: name(r.LocationSignature),
      arrival: isArrival(r) ? part : null, departure: isArrival(r) ? null : part,
      track: trackOf(r), trackChanged: trackChanged(r), canceled: !!r.Canceled, rows: [r]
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
    if (!found.has(id)) found.set(id, { code: e.ReasonCode, text: codeText(e.ReasonCode), eventId: e.EventId || null, place: hit, at: iso(s), off: Math.abs(ref - s) })
  }
  return [...found.values()].sort((a, b) => a.off - b.off).map(({ off, ...x }) => x)
}

// ---- Störningar på vägen (OperativeEvent) ----
const WORKS = '16'    // planerat banarbete: ingen nyhet för den som kör
const OTHER = '62'    // "Annat (järnväg)" utan text säger ingenting
const sectionSigs = (q) => [q?.FromLocation, q?.ViaLocation, q?.ToLocation, ...(q?.IntermediateLocation || [])].map((l) => l?.Signature).filter(Boolean)

/**
 * Alla driftplatser på vägen. Trafikverket lägger bara in dem när tåget har passerat, men de ligger kvar i två dygn,
 * så de hämtas från samma tåg i går eller i förrgår, eller från ett annat tåg som kört mellan samma två uppehåll.
 * stops: [{ sig, at, dep }] uppehållen i ordning (ankomst och avgång), pool: rader från tidigare körningar.
 * → { route: [{ sig, min }], missing: [[från, till]] } där min är planerad tid i minuter på dygnet
 */
export function routeFrom(stops, pool) {
  const runs = new Map()
  for (const r of pool || []) {
    const k = `${r.AdvertisedTrainIdent}|${day(r.ScheduledDepartureDateTime)}`
    if (!runs.has(k)) runs.set(k, [])
    runs.get(k).push(r)
  }
  const lists = [...runs.values()].map((l) => l.sort((a, b) => plannedOf(a) - plannedOf(b)))
  const at = (ms) => ((Math.round(ms / MIN) % 1440) + 1440) % 1440
  const route = stops.length ? [{ sig: stops[0].sig, min: at(stops[0].at) }] : []
  const missing = []
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i]
    let best = null
    for (const l of lists) {
      const from = l.findLastIndex((r) => r.LocationSignature === a.sig)
      const to = from < 0 ? -1 : l.findIndex((r, k) => k > from && r.LocationSignature === b.sig)
      if (to < 0) continue
      const between = l.slice(from + 1, to).filter((r) => !advertised(r))
      const time = plannedOf(l[to]) - plannedOf(l[from])
      if (between.length && (!best || time < best.time)) best = { time, start: plannedOf(l[from]), between }
    }
    if (!best) missing.push([a.sig, b.sig])
    for (const r of best?.between || []) if (route.at(-1).sig !== r.LocationSignature) {
      // Ett annat tåg kan gå fortare eller långsammare: tiden delas in efter hur långt det hade kommit
      const part = best.time > 0 ? (plannedOf(r) - best.start) / best.time : 0
      route.push({ sig: r.LocationSignature, min: at(a.dep + part * (b.at - a.dep)) })
    }
    route.push({ sig: b.sig, min: at(b.at) })
  }
  return { route, missing }
}

/** Uppehållen i en körning i ordning, till routeFrom */
export function routeStops(run) {
  const out = []
  for (const r of servedRows(run.rows)) {
    if (out.at(-1)?.sig === r.LocationSignature) out.at(-1).dep = plannedOf(r)
    else out.push({ sig: r.LocationSignature, at: plannedOf(r), dep: plannedOf(r) })
  }
  return out
}

/** För varje sträcka som saknas: tåget (nummer och dag) som körde båda uppehållen i går och gick fortast */
export function sisterTrains(missing, rows) {
  const out = new Set()
  const runs = new Map()
  for (const r of rows || []) {
    const k = `${r.AdvertisedTrainIdent}|${day(r.ScheduledDepartureDateTime)}`
    if (!runs.has(k)) runs.set(k, {})
    const run = runs.get(k), t = plannedOf(r)
    if (!(run[r.LocationSignature] > t)) run[r.LocationSignature] = t
  }
  for (const [a, b] of missing) {
    const best = [...runs].filter(([, s]) => s[b] > s[a]).sort(([, x], [, y]) => (x[b] - x[a]) - (y[b] - y[a]))[0]
    if (best) out.add(best[0].split('|')[0])
  }
  return [...out]
}

/**
 * Pågående störningar på den del av sträckan som är kvar, som tåget hinner fram till innan de väntas vara över.
 * route: [{ sig, min }] alla driftplatser i ordning med planerad tid (minuter på dygnet). Trafikverket ger bara
 * uppehållen i förväg, så utan route hittas bara störningar vid själva uppehållen.
 * major = Trafikverket har gått ut med ett meddelande till resenärer. Bara de ger notis.
 */
export function disruptionsAhead(run, delay, ctx) {
  const now = ctx.now ?? Date.now()
  const name = (sig) => ctx.stations?.[sig]?.name || sig
  const rows = servedRows(run.rows)
  const ownRoute = []
  for (const r of rows) if (ownRoute.at(-1)?.sig !== r.LocationSignature) ownRoute.push({ sig: r.LocationSignature, at: plannedOf(r) })
  let route = ownRoute
  if (ctx.route?.length) {
    // Klockslagen blir riktiga tider genom att räknas från första uppehållet som finns i båda
    const base = ownRoute.find((o) => ctx.route.some((p) => p.sig === o.sig))
    const from = base && ctx.route.find((p) => p.sig === base.sig)
    if (from) {
      const start = ctx.route.indexOf(from)
      let prev = from.min, t = base.at
      route = ctx.route.slice(start).map((p) => { t += (((p.min - prev) % 1440) + 1440) % 1440 * MIN; prev = p.min; return { sig: p.sig, at: t } })
    }
  }
  if (ctx.toSig) { const i = route.findLastIndex((p) => p.sig === ctx.toSig); if (i >= 0) route = route.slice(0, i + 1) }
  const known = new Set(route.map((p) => p.sig))
  const reported = run.rows.filter((r) => Number.isFinite(actualOf(r)))
  const last = reported.filter((r) => known.has(r.LocationSignature)).sort((a, b) => actualOf(a) - actualOf(b)).at(-1)
  const here = last ? route.findLastIndex((p) => p.sig === last.LocationSignature) : -1
  if (reported.length && here < 0) return []   // tåget har lämnat min del av sträckan

  const out = []
  for (const e of ctx.operative || []) {
    if (e.Deleted || e.EventState !== 1) continue
    const type = String(e.EventType?.EventTypeCode ?? '')
    if (type === WORKS) continue
    const impact = (e.TrafficImpact || []).filter((i) => !i.Deleted).sort((a, b) => T(a.ModifiedDateTime) - T(b.ModifiedDateTime)).at(-1)
    const msg = impact?.PublicMessage
    const major = !!(msg?.Header || msg?.Description)
    if (!major && (type === OTHER || !impact)) continue
    const until = T(impact?.EndDateTime)
    if (Number.isFinite(until) && until < now - (major ? 2 * 60 * MIN : 0)) continue
    if (T(e.StartDateTime) > now) continue
    let hit = null
    for (const q of e.EventSection || []) {
      const related = (e.RelatedEvent || []).map((x) => ctx.events?.find((r) => r.EventId === x.EventId)).filter(Boolean)
      const sigs = new Set([...sectionSigs(q), ...related.flatMap((r) => (r.SelectedSection || []).flatMap(sectionSigs))])
      const at = route.map((p, i) => ({ ...p, i })).filter((p) => sigs.has(p.sig))
      if (at.length < (q.ToLocation?.Signature ? 2 : 1)) continue   // en sträcka: tåget måste köra på den, inte bara nudda änden
      if (at.at(-1).i < here || (at.at(-1).i === here && at.length > 1)) continue   // redan förbi
      const first = at.find((p) => p.i >= here) || at.at(-1)
      if (!hit || first.at < hit.at) hit = first
    }
    if (!hit) continue
    const eta = hit.at + Math.max(0, delay) * MIN
    if (Number.isFinite(until) && eta > Math.max(until, now) + (major ? 30 * MIN : 0)) continue   // över innan tåget är där
    const q = e.EventSection.find((s) => sectionSigs(s).includes(hit.sig)) || e.EventSection[0]
    const ends = [q.FromLocation?.Signature, q.ToLocation?.Signature].filter(Boolean).map(name)
    out.push({
      id: e.OperativeEventId, major,
      title: (msg?.Header || String(e.EventType?.Description || 'Störning').replace(/\s*\(.*$/, '')).trim(),
      text: msg?.Description?.trim() || null,
      place: ends.join('–'), eta: iso(eta), until: iso(until)
    })
  }
  return out.sort((a, b) => Number(b.major) - Number(a.major) || T(a.eta) - T(b.eta)).slice(0, 5)
}

/**
 * Vems fel är det? Trafikverkets händelser saknar tågnummer i det öppna API:et, men 1409.se har OTN för samma EventId.
 * owners: { eventId: { otn, train } }. own = händelsen gäller det här tåget (säker orsak), train = ett annat tåg.
 */
export function nameCauses(status, run, owners) {
  const mine = new Set(run.rows.map((r) => String(r.OperationalTrainNumber || '')).filter(Boolean))
  mine.add(String(run.train))
  const list = (status.possibleReasons || []).map((p) => {
    const o = owners?.[p.eventId]
    if (!o?.otn) return p
    return mine.has(String(o.otn)) ? { ...p, own: true } : { ...p, train: String(o.train || o.otn) }
  })
  return { ...status, possibleReasons: list.sort((a, b) => Number(!!b.own) - Number(!!a.own)) }
}

// ---- Avstigningssida ----
/**
 * Plattformens sida i färdriktningen: 'H' höger, 'V' vänster, 'B' båda, null när det är osäkert.
 * sides: { station: [["1 3 3a", { granne: 'H', … }], …] }, sidan för tåg som kommer FRÅN grannen ('*' = varifrån som helst).
 * Listan ligger i databasen (app_secrets, platform_sides) och inte i repot.
 * path: driftplatserna i ordning. Alla kända grannar före stationen ska ge samma svar och de efter det motsatta,
 * annars visas ingen sida: hellre tomt än fel.
 */
export function platformSide(sides, sig, track, path) {
  const table = sides?.[sig]
  const t = String(track || '').trim().toLowerCase()
  if (!table || !t) return null
  const hit = table.find(([list]) => list.split(' ').includes(t))?.[1]
  if (!hit) return null
  if (hit['*']) return hit['*']
  const at = path.indexOf(sig)
  if (at < 0) return null
  const known = (list) => [...new Set(list.map((s) => hit[s]).filter(Boolean))]
  const before = known(path.slice(0, at)), after = known(path.slice(at + 1))
  if (before.length !== 1 || after.length > 1) return null
  if (after.length && before[0] !== 'B' && after[0] === before[0]) return null
  return before[0]
}

// ---- Plattformens längd ----
/**
 * Nyttjandelängden i meter för tåg som kommer till stationen, eller null när den inte är känd.
 * lengths: { station: { spår: meter | { granne: meter } } } från SJ:s register (TrAppen, Trafikplatser → Plattformar).
 * Längden kan bero på varifrån tåget kommer: då gäller den närmaste kända grannen före stationen i path.
 * Listan ligger i databasen (app_secrets, platform_lengths) och inte i repot.
 */
export function platformLength(lengths, sig, track, path) {
  const table = lengths?.[sig]
  const t = String(track || '').trim().toLowerCase()
  if (!table || !t) return null
  const key = Object.keys(table).find((k) => k.toLowerCase() === t)
  const hit = key == null ? null : table[key]
  if (typeof hit === 'number') return hit > 0 ? hit : null
  if (!hit || typeof hit !== 'object') return null
  const at = path.indexOf(sig)
  if (at < 0) return null
  for (let i = at - 1; i >= 0; i--) if (Number(hit[path[i]]) > 0) return Number(hit[path[i]])
  return null
}

// X2000 (SJ X2): motorvagn 17,255 m, manövervagn 22,255 m, mellanvagn 24,95 m (7 fordon = 164,26 m).
const X2 = { power: 17.255, cab: 22.255, middle: 24.95 }
// X55 (SJ 3000, Regina): fyra vagnar 1–4, 105 m per sätt. Trafikverket skriver "4-3-2-1" (tåg 491, 2027-01-01).
const X55 = 105

/**
 * Tågets längd i meter från vagnsordningen ("7-6-5-4-3-1"), eller null när den inte går att veta.
 * X2 känns igen på vagnarna 1 och 3–7 (ibland också 2), X55 på exakt 1–4. Ett andra sätt har tiotal (11, 13–17).
 * X2-sätt = motorvagn + manövervagn + mellanvagnar, X55-sätt = 105 m. Allt annat (lok, andra tågtyper) ger null,
 * och då varnar appen inte.
 */
export function trainLength(order) {
  if (!order) return null
  const parts = String(order).split('-')
  if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) return null
  const units = new Map()
  for (const p of parts.map(Number)) {
    const u = Math.floor(p / 10), car = p % 10
    const set = units.get(u) || new Set()
    if (set.has(car)) return null
    units.set(u, set.add(car))
  }
  let m = 0
  for (const cars of units.values()) {
    const has = (...c) => c.every((x) => cars.has(x))
    // X2: vagn 1 och 3, minst fem vagnar, inget över 7. Vagn 2 finns ibland med (548 2027-01-01: "7-6-5-4-3-2-1").
    // Motorvagnen har inget nummer, så varje numrerad vagn utöver manövervagnen är en mellanvagn.
    if (cars.size >= 5 && has(1, 3) && !cars.has(0) && [...cars].every((c) => c <= 7)) m += X2.power + X2.cab + (cars.size - 1) * X2.middle
    // X55: exakt vagn 1–4
    else if (cars.size === 4 && has(1, 2, 3, 4)) m += X55
    else return null
  }
  return Math.round(m)
}

/**
 * Plattformen vid varje uppehåll: { length, train, short }. train = tågets längd (null = okänd),
 * short = true bara när båda är kända och tåget är längre. Vagnsordningen tas från uppehållets egen avgång,
 * annars den senaste före (ankomst vid slutstationen).
 */
export function addPlatforms(stops, lengths, path) {
  let order = null
  for (const s of stops) {
    const own = s.rows.map((r) => carOrder(r)).find(Boolean)
    const length = platformLength(lengths, s.signature, s.track, path)
    const train = trainLength(own || order)
    if (own) order = own
    if (length) s.platform = { length, train, short: train != null && train > length }
  }
  return stops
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
  const path = ctx.route?.length ? ctx.route.map((p) => p.sig) : stops.map((s) => s.signature)
  for (const s of stops) { const side = platformSide(ctx.sides, s.signature, s.track, path); if (side) s.side = side }
  addPlatforms(stops, ctx.lengths, path)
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
  // Vagnsordningen och tåglängden (meter, bara X2) vid nästa avgång, annars den senaste som fanns
  const order = rest.map(carOrder).find(Boolean) || rows.map(carOrder).filter(Boolean).at(-1) || null
  const length = trainLength(order)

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
    ...(order ? { carOrder: order } : {}),
    ...(length ? { length } : {}),
    partlyCanceled: !allCanceled && rows.some((r) => r.Canceled),
    // Tåget har lämnat sista stationen Trafikverket känner till (utlandet), så mer kommer inte
    beyondData: !rest.length && !!last && !isArrival(last) && state !== 'canceled',
    reasons,
    possibleReasons: state === 'canceled' || state === 'arrived' ? [] : possibleReasons(rows, li, rest.find((r) => r.LocationSignature !== last?.LocationSignature) || rest[0], delay, ctx.events, now, codeText)
      .map((p) => ({ ...p, placeName: name(p.place) })),
    disruptions: state === 'canceled' || state === 'arrived' ? [] : disruptionsAhead(run, delay, { ...ctx, now }),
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
 * Vagnsordningen där jag kliver på, främsta vagnen först: "7-6-5-4-3-1" eller "Lok-9-8-7".
 * Trafikverkets TrainComposition med kod TNA001 ("Vagnsordning 7-6-5-4-3-1"). Annars null.
 */
export function carOrder(row) {
  const hit = (row?.TrainComposition || []).find((c) => c?.Code === 'TNA001' && /^Vagnsordning\s/i.test(c.Description || ''))
  if (!hit) return null
  const parts = hit.Description.replace(/^Vagnsordning\s+/i, '').replace(/\.$/, '').split(/\s*[-,]\s*/).filter(Boolean)
  return parts.length ? parts.join('-') : null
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
  const order = carOrder(dep)
  const length = trainLength(order)
  return {
    ...(order ? { carOrder: order } : {}),
    ...(length ? { length } : {}),
    fromSig: dep?.LocationSignature ?? null, toSig: arr?.LocationSignature ?? null,
    fromName: dep ? stations?.[dep.LocationSignature]?.name || dep.LocationSignature : lookup(leg.from),
    toName: arr ? stations?.[arr.LocationSignature]?.name || arr.LocationSignature : lookup(leg.to)
  }
}
