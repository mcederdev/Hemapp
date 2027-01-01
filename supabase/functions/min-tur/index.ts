// Tåginfo för Apple Watch (och webben): dagens tåg i mitt schema eller valfritt tågnummer, i realtid från Trafikverket.
// Delas av klockan och webben. Uträkningarna görs här (live.js), klockan visar bara svaret.
//
// Anrop: POST med JSON { action, ... }
//   pair_start  (inloggad på webben)  → { code, expires_at }   sexsiffrig kod, 5 minuter, en gång
//   pair_claim  { code, name }        → { token }              klockan byter koden mot en egen token
//   mine        { date? }             → dagens tåg i min tur    (inloggad eller klocka)
//   train       { train, date? }      → ett tåg                (inloggad eller klocka)
//   push_register { token|null, env } → { ok }                 klockans push-adress från Apple, null = av (bara klocka)
//   follow      { train | null }      → { ok }                 tåget jag följer, så att servern kan pusha om det (bara klocka)
//   push_tick                         → { sent }               körs varje minut av pg_cron (x-cron-secret)
//   armed       { stops: { nyckel: ankomst } } → { ok }        klockan har lagt de här notiserna själv, så servern skickar dem inte (bara klocka)
//   ack         { key }               → { ok }                 jag har sett notisen (OK på klockan), så den upprepas inte (bara klocka)
//   home        { household_id }      → { people: [...] }      köksskärmen: hur dagen ligger till för den i hushållet som kör tåg (inloggad, bara det egna hushållet)
// Klockan skickar sin token i x-watch-token. Webben skickar sin vanliga inloggning (Authorization).
//
// Trafikverkets nyckel ligger som secret TRAFIKVERKET_API_KEY och skrivs aldrig ut eller loggas.
// Apples push-nyckel ligger som secrets APNS_KEY (innehållet i .p8-filen), APNS_KEY_ID och APNS_TEAM_ID. Loggas aldrig.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { tourPlan, tourTrains, hhmm } from './turregister.js'
import { groupRuns, pickRun, trainStatus, tourState, legEnds, myArrival, tourBreaks, breakTimes, routeFrom, routeStops, sisterTrains, nameCauses, positionInfo } from './live.js'
import { pushAlerts, addReminders, shouldPush, expiresIn } from './push.js'
import { homeDay, tourSpan } from './home.js'
import { routeLine, shadowTick } from './position.js'

const TZ = 'Europe/Stockholm'
const API = 'https://api.trafikinfo.trafikverket.se/v2/data.json'
const TRAIN_TTL = 15_000           // ett tåg cachas cirka 15 sekunder
const EVENT_TTL = 60_000           // händelser (möjliga orsaker)
const STATIC_TTL = 24 * 3_600_000  // stationer och orsakskoder, ett dygn
const CODE_TTL = 5 * 60_000        // kopplingskoden gäller 5 minuter
const MAX_TRIES = 5                // fel försök innan en kod slutar gälla

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-watch-token' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } })
const fail = (status: number, error: string, message: string) => json({ error, message }, status)

// ---- Tid i svensk tidszon ----
const localDay = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const localTime = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
function tzOffset(ms: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms
}
/** 'YYYY-MM-DD' + 'HH:MM' svensk tid → ISO i UTC */
export function localIso(day: string, hm: string) {
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), +hm.slice(0, 2), +hm.slice(3, 5))
  return new Date(guess - tzOffset(guess - tzOffset(guess))).toISOString()
}

// ---- Hash ----
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
async function hmac(secret: string, s: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(s)))
}
const randomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
const randomToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// ---- Trafikverket ----
const esc = (s: string) => s.replace(/[^0-9A-Za-z,:.+\-]/g, '')
const inc = (list: string[]) => list.map((i) => `<INCLUDE>${i}</INCLUDE>`).join('')
class ApiError extends Error {}

async function ask(key: string, queries: string) {
  let r: Response
  try {
    r = await fetch(API, { method: 'POST', headers: { 'content-type': 'text/xml' }, body: `<REQUEST><LOGIN authenticationkey="${esc(key)}"/>${queries}</REQUEST>`, signal: AbortSignal.timeout(12000) })
  } catch {
    throw new ApiError('Kunde inte nå Trafikverket')
  }
  const text = await r.text()
  let j: any
  try { j = JSON.parse(text) } catch { /* inte JSON */ }
  const res = j?.RESPONSE?.RESULT
  const err = Array.isArray(res) ? res.find((x: any) => x?.ERROR)?.ERROR : null
  if (r.status === 401) throw new ApiError('Trafikverket godkände inte nyckeln')
  if (err) throw new ApiError(`Trafikverket: ${String(err.MESSAGE || 'fel').slice(0, 200)}`)
  if (!r.ok || !Array.isArray(res)) throw new ApiError(`Trafikverket svarade ${r.status}`)
  return res
}
const pick = (res: any[], k: string) => res.flatMap((x) => x?.[k] || [])

let statics: { at: number, stations: Record<string, { name: string, lon: number | null, lat: number | null }>, codes: Record<string, string>, sides: Record<string, any>, lengths: Record<string, any> } | null = null
async function loadStatic(key: string) {
  if (statics && Date.now() - statics.at < STATIC_TTL) return statics
  const res = await ask(key,
    `<QUERY objecttype="TrainStation" namespace="rail.infrastructure" schemaversion="1.5"><FILTER><EXISTS name="LocationSignature" value="true"/></FILTER>${inc(['LocationSignature', 'AdvertisedLocationName', 'Geometry.WGS84'])}</QUERY>` +
    `<QUERY objecttype="ReasonCode" namespace="Rail.TrafficInfo" schemaversion="1.0"><FILTER><EXISTS name="Code" value="true"/></FILTER>${inc(['Code', 'Level3Description'])}</QUERY>`)
  const stations: Record<string, any> = {}
  for (const s of pick(res, 'TrainStation')) {
    const m = /\(\s*(-?[\d.]+)\s+(-?[\d.]+)/.exec(s.Geometry?.WGS84 || '')
    stations[s.LocationSignature] = { name: s.AdvertisedLocationName || s.LocationSignature, lon: m ? +m[1] : null, lat: m ? +m[2] : null }
  }
  const codes: Record<string, string> = {}
  for (const c of pick(res, 'ReasonCode')) if (c.Code && c.Level3Description) codes[c.Code] = c.Level3Description
  // Vilken sida plattformen ligger på, per station och spår. Saknas listan visas ingen sida.
  let sides = {}
  try {
    const { data } = await db.from('app_secrets').select('value').eq('name', 'platform_sides').maybeSingle()
    if (data?.value) sides = JSON.parse(data.value)
  } catch (e) { console.error('min-tur sidor', (e as Error)?.message) }
  // Plattformarnas nyttjandelängd (SJ:s register). Saknas listan varnar appen inte för kort plattform.
  let lengths = {}
  try {
    const { data } = await db.from('app_secrets').select('value').eq('name', 'platform_lengths').maybeSingle()
    if (data?.value) lengths = JSON.parse(data.value)
  } catch (e) { console.error('min-tur längder', (e as Error)?.message) }
  statics = { at: Date.now(), stations, codes, sides, lengths }
  return statics
}

let eventCache: { at: number, events: any[], operative: any[] } | null = null
const trainCache = new Map<string, { at: number, rows: any[], positions: any[] }>()

/** Hämtar tågen (som inte redan är cachade) med en fråga. from/to = avgångsdagar. */
async function loadTrains(key: string, trains: string[], from: string, to: string) {
  const now = Date.now()
  const cacheKey = (t: string) => `${t}|${from}|${to}`
  const todo = trains.filter((t) => !(now - (trainCache.get(cacheKey(t))?.at ?? 0) < TRAIN_TTL))
  const needEvents = !eventCache || now - eventCache.at > EVENT_TTL
  if (todo.length || needEvents) {
    const recent = new Date(now - 10 * 60_000).toISOString()
    let q = ''
    if (todo.length) {
      q += `<QUERY objecttype="TrainAnnouncement" namespace="Rail.TrafficInfo" schemaversion="2.0" orderby="AdvertisedTimeAtLocation"><FILTER><AND>` +
        `<IN name="AdvertisedTrainIdent" value="${esc(todo.join(','))}"/>` + // också driftplatser utan resandeutbyte (Advertised false)
        `<GTE name="ScheduledDepartureDateTime" value="${from}"/><LT name="ScheduledDepartureDateTime" value="${addDays(to, 1)}"/></AND></FILTER>` +
        inc(['AdvertisedTrainIdent', 'Advertised', 'ScheduledDepartureDateTime', 'InformationOwner', 'ActivityType', 'LocationSignature', 'AdvertisedTimeAtLocation', 'EstimatedTimeAtLocation',
          'TimeAtLocation', 'TimeAtLocationWithSeconds', 'TrackAtLocation', 'Canceled', 'Deviation', 'FromLocation', 'ToLocation', 'TypeOfTraffic', 'OperationalTrainNumber', 'TrainComposition']) + `</QUERY>` +
        `<QUERY objecttype="TrainPosition" namespace="järnväg.trafikinfo" schemaversion="1.1"><FILTER><AND>` +
        `<IN name="Train.AdvertisedTrainNumber" value="${esc(todo.join(','))}"/><EQ name="Status.Active" value="true"/><GTE name="ModifiedTime" value="${recent}"/></AND></FILTER></QUERY>`
    }
    if (needEvents) q += `<QUERY objecttype="RailwayEvent" namespace="ols.open" schemaversion="1.0"><FILTER><GTE name="StartDateTime" value="${new Date(now - 9 * 3_600_000).toISOString()}"/></FILTER></QUERY>`
    const [res, operative] = await Promise.all([ask(key, q), needEvents ? loadOperative(key) : null])
    const ann = pick(res, 'TrainAnnouncement'), pos = pick(res, 'TrainPosition')
    if (todo.length) await addTechnical(key, todo, from, to, ann)
    for (const t of todo) {
      trainCache.set(cacheKey(t), {
        at: now, rows: ann.filter((a: any) => a.AdvertisedTrainIdent === t),
        positions: pos.filter((p: any) => String(p.Train?.AdvertisedTrainNumber) === t)
      })
    }
    if (needEvents) eventCache = { at: now, events: pick(res, 'RailwayEvent'), operative: operative ?? eventCache?.operative ?? [] }
    if (trainCache.size > 500) for (const [k, v] of trainCache) if (now - v.at > TRAIN_TTL * 4) trainCache.delete(k)
  }
  return Object.fromEntries(trains.map((t) => [t, trainCache.get(cacheKey(t))!]))
}

// Större pågående störningar (signalfel i Alvesta och liknande). Egen fråga, så att ett fel här aldrig stoppar tågen.
async function loadOperative(key: string) {
  try {
    return pick(await ask(key, `<QUERY objecttype="OperativeEvent" namespace="ols.open" schemaversion="1.0"><FILTER><EQ name="EventState" value="1"/></FILTER><EXCLUDE>TrafficImpact.SelectedSection</EXCLUDE></QUERY>`), 'OperativeEvent')
  } catch (e) {
    console.error('min-tur störningar', (e as Error)?.message)
    return null
  }
}

// Driftplatserna på vägen (routeFrom). Sparas i 6 timmar. Saknas de letas störningar bara vid uppehållen.
const ROUTE_TTL = 6 * 3_600_000
const routeCache = new Map<string, { at: number, route: any[] | null }>()
async function loadRoute(key: string, run: any) {
  const k = `${run.train}|${run.date}`
  const hit = routeCache.get(k)
  if (hit && Date.now() - hit.at < (hit.route ? ROUTE_TTL : 10 * 60_000)) return hit.route
  let route: any[] | null = null
  try {
    const today = localDay(new Date()), from = addDays(today, -2)
    const query = (filter: string, to: string) => `<QUERY objecttype="TrainAnnouncement" namespace="Rail.TrafficInfo" schemaversion="2.0"><FILTER><AND>${filter}` +
      `<GTE name="ScheduledDepartureDateTime" value="${from}"/><LT name="ScheduledDepartureDateTime" value="${to}"/></AND></FILTER>` +
      inc(['AdvertisedTrainIdent', 'Advertised', 'ScheduledDepartureDateTime', 'LocationSignature', 'AdvertisedTimeAtLocation']) + `</QUERY>`
    const stops = routeStops(run)
    const byTrain = async (trains: string[]) => pick(await ask(key, query(`<IN name="AdvertisedTrainIdent" value="${esc(trains.join(','))}"/>`, today)), 'TrainAnnouncement')
    let pool = await byTrain([run.train])
    let r = routeFrom(stops, pool)
    if (r.missing.length) {
      const sigs = [...new Set(r.missing.flat())].filter((s) => /^[\p{L}\d]+$/u.test(s))
      const others = pick(await ask(key, query(`<EQ name="Advertised" value="true"/><IN name="LocationSignature" value="${sigs.join(',')}"/>`, today)), 'TrainAnnouncement')
      const trains = sisterTrains(r.missing, others)
      if (trains.length) { pool = pool.concat(await byTrain(trains)); r = routeFrom(stops, pool) }
    }
    route = r.route
  } catch (e) {
    console.error('min-tur sträcka', (e as Error)?.message)
  }
  routeCache.set(k, { at: Date.now(), route })
  if (routeCache.size > 300) routeCache.delete(routeCache.keys().next().value!)
  return route
}

// Vilket tåg en händelse beror på. Trafikverkets öppna data saknar det, men 1409.se har tågnumret (OTN) för samma EventId.
// Tjänsten är inofficiell: svarar den inte visas händelsen som en möjlig orsak precis som förut. Bara händelsens id skickas dit.
const ownerCache = new Map<string, { at: number, owner: { otn: string, train: string | null } | null }>()
async function eventOwner(key: string, id: string) {
  const hit = ownerCache.get(id)
  if (hit && Date.now() - hit.at < (hit.owner ? 6 * 3_600_000 : 3 * 60_000)) return hit.owner
  let owner: { otn: string, train: string | null } | null = null
  try {
    const r = await fetch(`https://api.tydalsystems.se/1409/event.php?key=null&eventID=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(3000) })
    const otn = r.ok ? String((await r.json())?.event?.tagNr ?? '') : ''
    if (/^\d{1,6}$/.test(otn)) {
      // Tågnumret som resenärer och turen använder (OTN 11073 = tåg 1073)
      const today = localDay(new Date())
      const rows = await ask(key, `<QUERY objecttype="TrainAnnouncement" namespace="Rail.TrafficInfo" schemaversion="2.0" limit="1"><FILTER><AND><EQ name="OperationalTrainNumber" value="${otn}"/>` +
        `<GTE name="ScheduledDepartureDateTime" value="${addDays(today, -1)}"/><LT name="ScheduledDepartureDateTime" value="${addDays(today, 1)}"/></AND></FILTER>${inc(['AdvertisedTrainIdent'])}</QUERY>`)
        .then((x) => pick(x, 'TrainAnnouncement')).catch(() => [])
      owner = { otn, train: rows[0]?.AdvertisedTrainIdent ?? null }
    }
  } catch { /* 1409 svarar inte: ingen koppling */ }
  ownerCache.set(id, { at: Date.now(), owner })
  if (ownerCache.size > 500) ownerCache.delete(ownerCache.keys().next().value!)
  return owner
}

/** Samma tåg dagen innan visar hur mycket luft tidtabellen har in mot stationen */
const dayBefore = (runs: any[], run: any) => runs.find((r) => r.date === addDays(run.date, -1) && r.owner === run.owner)?.rows ?? null

/** Hela svaret för ett tåg: läget, störningar på vägen och vilket tåg som orsakat förseningen. */
async function fullStatus(key: string, run: any, entry: any, st: any, now: number, opts: { toSig?: string | null, causes?: boolean, handled?: Set<string> } = {}) {
  const route = await loadRoute(key, run)
  const status: any = trainStatus(run, positionFor(entry.positions, run.date), {
    ...st, events: eventCache?.events ?? [], operative: eventCache?.operative ?? [], route, toSig: opts.toSig, now, fetchedAt: entry.at
  })
  addReminders(status, run, { now, before: dayBefore(groupRuns(entry.rows), run), handled: opts.handled })
  if (opts.causes === false || !status.possibleReasons.length) return status
  const ids = status.possibleReasons.map((p: any) => p.eventId).filter(Boolean).slice(0, 5)
  const owners = Object.fromEntries(await Promise.all(ids.map(async (id: string) => [id, await eventOwner(key, id)])))
  return nameCauses(status, run, owners)
}

// Teknisk tid (t.ex. 18:31 när den annonserade är 18:30). Egen fråga, så att ett fel här aldrig stoppar resten.
// Trafikverket har två fält som kan bära den; det som fungerar sparas.
let techField: string | null | undefined
async function addTechnical(key: string, trains: string[], from: string, to: string, ann: any[]) {
  if (techField === null) return
  for (const field of techField ? [techField] : ['TechnicalDateTime', 'LocationDateTimeOTN']) {
    try {
      const res = await ask(key, `<QUERY objecttype="TrainAnnouncement" namespace="Rail.TrafficInfo" schemaversion="2.0"><FILTER><AND>` +
        `<IN name="AdvertisedTrainIdent" value="${esc(trains.join(','))}"/><EQ name="Advertised" value="true"/>` +
        `<GTE name="ScheduledDepartureDateTime" value="${from}"/><LT name="ScheduledDepartureDateTime" value="${addDays(to, 1)}"/></AND></FILTER>` +
        inc(['AdvertisedTrainIdent', 'LocationSignature', 'ActivityType', 'AdvertisedTimeAtLocation', field]) + `</QUERY>`)
      const k = (r: any) => `${r.AdvertisedTrainIdent}|${r.LocationSignature}|${r.ActivityType}|${r.AdvertisedTimeAtLocation}`
      const tech = new Map(pick(res, 'TrainAnnouncement').filter((r: any) => r[field]).map((r: any) => [k(r), r[field]]))
      for (const r of ann) { const t = tech.get(k(r)); if (t) r.TechnicalDateTime = t }
      if (!techField) console.log('min-tur teknisk tid från', field, tech.size)
      techField = field
      return
    } catch (e) {
      if (techField) return   // tillfälligt fel: försök igen nästa gång
    }
  }
  techField = null   // inget av fälten finns: sluta fråga
}

// Positionen som hör till körningen (avgångsdagen), annars den senaste
function positionFor(positions: any[], date: string) {
  const sorted = [...positions].sort((a, b) => Date.parse(b.ModifiedTime || 0) - Date.parse(a.ModifiedTime || 0))
  return sorted.find((p) => String(p.Train?.OperationalTrainDepartureDate || '').slice(0, 10) === date) || sorted[0] || null
}

// ---- Vem frågar ----
type Who = { kind: 'user' | 'watch', members: { id: string, household_id: string }[], deviceId?: string, push?: boolean, handled?: Set<string> }
async function whoIs(req: Request): Promise<Who | null> {
  const watch = req.headers.get('x-watch-token')
  if (watch) {
    const { data } = await db.from('watch_devices').select('id, member_id, household_id, last_seen_at, push_token, push_ok_at, push_state').eq('token_hash', await sha256(watch)).maybeSingle()
    if (!data) return null
    if (!data.last_seen_at || Date.now() - Date.parse(data.last_seen_at) > 5 * 60_000) await db.from('watch_devices').update({ last_seen_at: new Date().toISOString() }).eq('id', data.id)
    return { kind: 'watch', members: [{ id: data.member_id, household_id: data.household_id }], deviceId: data.id, push: !!(data.push_token && data.push_ok_at),
      handled: new Set([...Object.keys(data.push_state?.sent || {}), ...Object.keys(data.push_state?.acked || {})]) }
  }
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data } = await db.auth.getUser(token)
  if (!data?.user) return null
  const { data: ms } = await db.from('members').select('id, household_id').eq('user_id', data.user.id)
  if (!ms?.length) return null
  return { kind: 'user', members: ms }
}

// ---- Min tur: mina pass den dagen → tåg ----
async function myLegs(who: Who, date: string) {
  const ids = who.members.map((m) => m.id)
  const legs: any[] = []
  const titles: string[] = []
  const breaks: any[] = []
  const { data: regRows } = await db.from('tour_registers').select('member_id, month, tours').in('member_id', ids)
  const regs: Record<string, any> = {}
  for (const r of regRows ?? []) regs[r.month] = r
  // Bara mina egna pass (kalendern kan läsas av hela hushållet, men här gäller bara mitt medlems-id)
  const tours: any[] = []
  const { data: evs } = await db.from('events').select('title, starts_at, ends_at, all_day, member_id, category')
    .in('member_id', ids).eq('all_day', false)
    .gte('starts_at', `${addDays(date, -2)}T00:00:00Z`).lte('starts_at', `${addDays(date, 1)}T00:00:00Z`)
  for (const e of evs ?? []) {
    if (!e.ends_at) continue
    const d1 = localDay(new Date(e.starts_at)), d2 = localDay(new Date(e.ends_at))
    if (d1 > date || d2 < date) continue
    const plan = tourPlan(regs, e.title, d1, d2, mins(localTime(new Date(e.starts_at))))
    titles.push(e.title)
    // Turer (finns i turregistret) och jobbpass, för köksskärmens start och slut
    if (plan || e.category === 'jobb') tours.push(e)
    // Minuter från startdagens midnatt → ISO
    const abs = (day: string, m: number) => localIso(addDays(day, Math.floor(m / 1440)), hhmm(m % 1440))
    for (const b of tourBreaks(plan)) {
      const start = abs(b.day, b.start), leaveAt = abs(b.day, b.leave)
      if (localDay(new Date(start)) !== date && localDay(new Date(leaveAt)) !== date) continue
      breaks.push({ kind: b.kind, start, leaveAt, prev: b.prev && `${b.prev.train}|${b.prev.day}`, next: `${b.next.train}|${b.next.day}`, nextTrain: b.next.train, nextDep: abs(b.day, b.next.dep) })
    }
    for (const t of tourTrains(plan)) {
      if (t.depDay !== date && t.arrDay !== date) continue
      // Tjänstetågen 8xxxx (t.ex. till Köpenhamn) heter något annat hos Trafikverket. De följs med tågnummer i klockan.
      if (/^8\d{4}$/.test(t.train)) continue
      legs.push({ train: t.train, date: t.depDay, from: t.from, to: t.to, dep: localIso(t.depDay, t.dep), arr: localIso(t.arrDay, t.arr), depLocal: `${t.depDay}T${t.dep}`, arrLocal: `${t.arrDay}T${t.arr}`, source: 'turregister', tour: e.title })
    }
  }
  // Samma tåg samma dag bara en gång
  const seen = new Set<string>()
  return {
    titles: [...new Set(titles)],
    tours,
    breaks: breaks.sort((a, b) => a.start.localeCompare(b.start)),
    legs: legs.filter((l) => { const k = `${l.train}|${l.date}`; if (seen.has(k)) return false; seen.add(k); return true })
  }
}

// ---- Push via Apple (APNs) ----
const BUNDLE = 'se.mcederdev.mintur'
let apnsJwt: { at: number, jwt: string } | null = null
const b64url = (b: Uint8Array | string) => btoa(typeof b === 'string' ? b : String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
async function apnsToken() {
  if (apnsJwt && Date.now() - apnsJwt.at < 40 * 60_000) return apnsJwt.jwt
  const pem = Deno.env.get('APNS_KEY'), kid = Deno.env.get('APNS_KEY_ID'), team = Deno.env.get('APNS_TEAM_ID') || '3RCV5VJ8HP'
  if (!pem || !kid) return null
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const head = b64url(JSON.stringify({ alg: 'ES256', kid })), claims = b64url(JSON.stringify({ iss: team, iat: Math.floor(Date.now() / 1000) }))
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`)))
  apnsJwt = { at: Date.now(), jwt: `${head}.${claims}.${b64url(sig)}` }
  return apnsJwt.jwt
}
/** Skickar en notis. Svarar 'ok', 'gone' (adressen gäller inte längre) eller 'fail'. */
async function apnsSend(device: { push_token: string, push_env: string | null }, alert: { key: string, kind: string, title: string, subtitle?: string, body: string }, expires = 600) {
  const jwt = await apnsToken()
  if (!jwt) return 'fail'
  const host = device.push_env === 'production' ? 'api.push.apple.com' : 'api.sandbox.push.apple.com'
  try {
    const r = await fetch(`https://${host}/3/device/${device.push_token}`, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { authorization: `bearer ${jwt}`, 'apns-topic': BUNDLE, 'apns-push-type': 'alert', 'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + expires), 'apns-collapse-id': alert.key.slice(0, 64) },
      body: JSON.stringify({ aps: { alert: { title: alert.title, subtitle: alert.subtitle, body: alert.body }, sound: 'default', category: 'MINTUR_ALERT', 'thread-id': 'mintur', 'interruption-level': 'time-sensitive' }, kind: alert.kind, key: alert.key })
    })
    if (r.ok) return 'ok'
    const why = (await r.json().catch(() => ({})))?.reason
    console.error('apns', r.status, why)
    return r.status === 410 || why === 'BadDeviceToken' || why === 'Unregistered' ? 'gone' : 'fail'
  } catch {
    return 'fail'
  }
}

/** Varje minut: för varje klocka med push, kolla turens pågående tåg och tåget den följer, och skicka det som är nytt. */
async function pushTick(key: string) {
  const { data: devices } = await db.from('watch_devices').select('id, member_id, household_id, push_token, push_env, follow_train, follow_until, push_state').not('push_token', 'is', null)
  if (!devices?.length) return { devices: 0, sent: 0 }
  const now = Date.now(), today = localDay(new Date(now))
  type Watch = { device: any, train: string, date?: string, depLocal?: string, arrLocal?: string }
  const watches: Watch[] = []
  for (const d of devices) {
    const { legs } = await myLegs({ kind: 'watch', members: [{ id: d.member_id, household_id: d.household_id }] }, today)
    // Bara tåg som går nu: från 30 min före avgång till 3 timmar efter planerad ankomst (förseningar)
    for (const l of legs) if (now > Date.parse(l.dep) - 30 * 60_000 && now < Date.parse(l.arr) + 3 * 3_600_000) watches.push({ ...l, device: d })
    if (d.follow_train && d.follow_until && Date.parse(d.follow_until) > now) watches.push({ device: d, train: d.follow_train })
  }
  if (!watches.length) return { devices: devices.length, sent: 0 }
  const trains = [...new Set(watches.map((w) => w.train))]
  const [st, data] = await Promise.all([loadStatic(key), loadTrains(key, trains, addDays(today, -1), today)])
  const name = (sig: string) => st.stations[sig]?.name || sig
  let sent = 0
  const states = new Map<string, any>()
  for (const w of watches) {
    const d = w.device
    const state = states.get(d.id) ?? structuredClone(d.push_state || {})
    states.set(d.id, state)
    if (!d.push_token) continue
    const runs = groupRuns(data[w.train].rows)
    const run = pickRun(runs, w.date ? { date: w.date, owner: 'SJ', dep: (w as any).depLocal } : {}, now)
    if (!run) continue
    const ends = w.date ? legEnds(run, w as any, st.stations) : { fromSig: null, toSig: null }
    const status = await fullStatus(key, run, data[w.train], st, now, { toSig: ends.toSig, causes: false })
    const memKey = `${run.train}|${run.date}`
    state.trains ??= {}; state.sent ??= {}
    const before = dayBefore(runs, run)
    const { alerts, memory } = pushAlerts(run, status, { before, fromSig: ends.fromSig, toSig: ends.toSig, memory: state.trains[memKey], now, name })
    state.trains[memKey] = { ...memory, at: now }
    // Skuggläge: ankomsten också från position och fart, sparas bara (position.js). Ett fel här stoppar aldrig notiserna.
    try {
      const p = positionInfo(positionFor(data[w.train].positions, run.date), st.stations, now)
      const pos = p?.point ? { at: Date.parse(p.at), point: p.point, speed: p.speed } : null
      state.shadowPos ??= {}
      const sh = shadowTick(state.shadow, run, { before, fromSig: ends.fromSig, toSig: ends.toSig, line: routeLine(await loadRoute(key, run), st.stations), pos, prev: state.shadowPos[memKey], now })
      state.shadow = sh.shadow
      if (sh.prev) state.shadowPos[memKey] = sh.prev
    } catch (e) { console.error('min-tur skugga', (e as Error)?.message) }
    state.acked ??= {}
    if (alerts.length) {
      // Det klockan har meddelat medan vi hämtade tågen: lagda notiser och OK
      const { data: fresh } = await db.from('watch_devices').select('push_state').eq('id', d.id).maybeSingle()
      state.armed = fresh?.push_state?.armed ?? {}
      Object.assign(state.acked, fresh?.push_state?.acked || {})
    }
    for (const a of alerts) {
      const prev = typeof state.sent[a.key] === 'number' ? { at: state.sent[a.key], n: 1, last: state.sent[a.key] } : state.sent[a.key]
      if (!shouldPush(state, a, now)) continue
      const res = await apnsSend(d, a, expiresIn(a, !prev))
      if (res === 'ok') { state.sent[a.key] = { at: prev?.at ?? now, n: (prev?.n ?? 0) + 1, last: now, why: prev?.why ?? (a as any).why }; sent++; state.ok = true }
      if (res === 'gone') { d.push_token = null; break }
    }
  }
  // Spara läget, glöm det som är äldre än ett dygn
  for (const d of devices) {
    const state = states.get(d.id)
    if (!state && d.push_token) continue
    const s = state || {}
    for (const k of Object.keys(s.sent || {})) if (now - (s.sent[k]?.at ?? s.sent[k]) > 86_400_000) { delete s.sent[k]; if (s.acked) delete s.acked[k] }
    for (const k of Object.keys(s.trains || {})) if (now - (s.trains[k].at || 0) > 86_400_000) delete s.trains[k]
    for (const k of Object.keys(s.shadowPos || {})) if (now - (s.shadowPos[k]?.at || 0) > 3_600_000) delete s.shadowPos[k]
    const ok = s.ok; delete s.ok
    // OK från klockan kan ha kommit medan vi räknade: slå ihop med det som ligger i databasen nu
    const { data: fresh } = await db.from('watch_devices').select('push_state').eq('id', d.id).maybeSingle()
    s.acked = { ...(s.acked || {}), ...(fresh?.push_state?.acked || {}) }
    s.armed = fresh?.push_state?.armed ?? {}
    for (const k of Object.keys(s.acked)) if (now - s.acked[k] > 2 * 86_400_000) delete s.acked[k]
    await db.from('watch_devices').update({ push_state: s, ...(ok ? { push_ok_at: new Date().toISOString() } : {}), ...(d.push_token ? {} : { push_token: null, push_ok_at: null }) }).eq('id', d.id)
  }
  return { devices: devices.length, sent }
}

const statusTime = (l: any) => Date.parse(l.dep || l.status?.startsAt || '') || Infinity

/** Mina tåg och raster den dagen, med läget från Trafikverket. Samma för klockan och köksskärmen. */
async function mineFor(key: string, who: Who, date: string) {
  const { titles, tours, legs, breaks } = await myLegs(who, date)
  if (legs.length) {
    const trains = [...new Set(legs.map((l) => l.train))]
    const [st, data] = await Promise.all([loadStatic(key), loadTrains(key, trains, addDays(date, -1), date)])
    const now = Date.now()
    await Promise.all(legs.map(async (l) => {
      const run = pickRun(groupRuns(data[l.train].rows), { date: l.date, owner: 'SJ', dep: l.depLocal }, now)
      // Min del av tåget: stationerna där turen börjar och slutar, med namn från Trafikverket när tiderna stämmer
      Object.assign(l, legEnds(run, l, st.stations))
      l.status = run ? await fullStatus(key, run, data[l.train], st, now, { toSig: (l as any).toSig, handled: who.handled }) : null
      if (!run) l.error = 'not_found'
      l.done = !!myArrival(l)?.actual   // framme där min del slutar, även om tåget kör vidare
      delete l.depLocal; delete l.arrLocal
    }))
    legs.sort((a, b) => statusTime(a) - statusTime(b))
  }
  const outBreaks = breaks.map(({ prev, ...b }) => ({ ...b, ...breakTimes(b, legs.find((l) => `${l.train}|${l.date}` === prev)) }))
  return { titles, tours, legs, breaks: outBreaks }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, 'method', 'Använd POST')
  const body = await req.json().catch(() => ({}))
  const action = String(body.action || '')
  const today = localDay(new Date())

  try {
    // Klockan byter en kod mot en token. Kräver ingen inloggning, men koden gäller 5 minuter, en gång och tål få fel.
    if (action === 'pair_claim') {
      const code = String(body.code || '')
      if (!/^\d{6}$/.test(code)) return fail(400, 'bad_code', 'Koden är sex siffror')
      const { data: secrets } = await db.from('app_secrets').select('value').eq('name', 'cron_secret').maybeSingle()
      const hash = await hmac(secrets?.value || 'klocka', code)
      const { data: open } = await db.from('watch_pair_codes').select('id, member_id, household_id, code_hash, attempts')
        .is('used_at', null).gte('expires_at', new Date().toISOString()).lt('attempts', MAX_TRIES)
      const hit = (open ?? []).find((c) => c.code_hash === hash)
      if (!hit) {
        // Ett fel försök räknas på alla koder som gäller just nu, så att ingen kan prova sig fram
        for (const c of open ?? []) await db.from('watch_pair_codes').update({ attempts: c.attempts + 1 }).eq('id', c.id)
        return fail(400, 'wrong_code', 'Fel kod, eller så har den gått ut. Ta fram en ny kod på webben.')
      }
      await db.from('watch_pair_codes').update({ used_at: new Date().toISOString() }).eq('id', hit.id)
      const token = randomToken()
      const name = String(body.name || 'Apple Watch').replace(/[^\p{L}\p{N} '’.-]/gu, '').slice(0, 40) || 'Apple Watch'
      const { error } = await db.from('watch_devices').insert({ member_id: hit.member_id, household_id: hit.household_id, name, token_hash: await sha256(token) })
      if (error) return fail(500, 'db', 'Kunde inte spara klockan')
      return json({ token })
    }

    // Varje minut från pg_cron: skicka push om tågen
    if (action === 'push_tick') {
      const { data: secrets } = await db.from('app_secrets').select('value').eq('name', 'cron_secret').maybeSingle()
      if (!secrets?.value || req.headers.get('x-cron-secret') !== secrets.value) return fail(401, 'unauthorized', 'Fel nyckel')
      const key = Deno.env.get('TRAFIKVERKET_API_KEY')
      if (!key) return fail(500, 'no_key', 'Nyckeln till Trafikverket saknas på servern')
      return json(await pushTick(key))
    }

    const who = await whoIs(req)
    if (!who) return fail(401, 'unauthorized', 'Inte kopplad eller inte inloggad')

    if (action === 'pair_start') {
      if (who.kind !== 'user') return fail(403, 'forbidden', 'Bara på webben')
      const me = who.members[0]
      const { data: secrets } = await db.from('app_secrets').select('value').eq('name', 'cron_secret').maybeSingle()
      // En ny kod gör att tidigare koder slutar gälla
      await db.from('watch_pair_codes').update({ used_at: new Date().toISOString() }).eq('member_id', me.id).is('used_at', null)
      const code = randomCode()
      const expires_at = new Date(Date.now() + CODE_TTL).toISOString()
      const { error } = await db.from('watch_pair_codes').insert({ member_id: me.id, household_id: me.household_id, code_hash: await hmac(secrets?.value || 'klocka', code), expires_at })
      if (error) return fail(500, 'db', 'Kunde inte skapa en kod')
      return json({ code, expires_at })
    }

    if (action === 'push_register') {
      if (who.kind !== 'watch') return fail(403, 'forbidden', 'Bara från klockan')
      // token null = påminnelserna är avslagna på klockan
      if (body.token == null) {
        await db.from('watch_devices').update({ push_token: null, push_ok_at: null }).eq('id', who.deviceId)
        return json({ ok: true })
      }
      const token = String(body.token)
      if (!/^[0-9a-f]{32,200}$/i.test(token)) return fail(400, 'bad_token', 'Ogiltig push-adress')
      const env = body.env === 'production' ? 'production' : 'sandbox'
      const { data: cur } = await db.from('watch_devices').select('push_token').eq('id', who.deviceId).maybeSingle()
      // Ny adress: push räknas som fungerande först när Apple har tagit emot en notis till den
      await db.from('watch_devices').update({ push_token: token, push_env: env, ...(cur?.push_token === token ? {} : { push_ok_at: null }) }).eq('id', who.deviceId)
      return json({ ok: true })
    }

    if (action === 'ack') {
      if (who.kind !== 'watch') return fail(403, 'forbidden', 'Bara från klockan')
      const k = String(body.key || '').slice(0, 200)
      if (!k) return fail(400, 'bad_key', 'Nyckel saknas')
      const { data: cur } = await db.from('watch_devices').select('push_state').eq('id', who.deviceId).maybeSingle()
      const s = cur?.push_state || {}
      s.acked = { ...(s.acked || {}), [k]: Date.now() }
      await db.from('watch_devices').update({ push_state: s }).eq('id', who.deviceId)
      return json({ ok: true })
    }

    if (action === 'armed') {
      if (who.kind !== 'watch') return fail(403, 'forbidden', 'Bara från klockan')
      // Hela listan varje gång: det som inte längre är med tar servern över igen
      const armed = Object.fromEntries(Object.entries(body.stops && typeof body.stops === 'object' ? body.stops : {})
        .map(([k, v]) => [k, Date.parse(String(v))] as const).filter(([k, v]) => k.startsWith('stop|') && k.length <= 64 && Number.isFinite(v)).slice(0, 40))
      const { data: cur } = await db.from('watch_devices').select('push_state').eq('id', who.deviceId).maybeSingle()
      await db.from('watch_devices').update({ push_state: { ...(cur?.push_state || {}), armed } }).eq('id', who.deviceId)
      return json({ ok: true })
    }

    if (action === 'follow') {
      if (who.kind !== 'watch') return fail(403, 'forbidden', 'Bara från klockan')
      const train = body.train == null ? null : String(body.train)
      if (train !== null && !/^\d{1,6}$/.test(train)) return fail(400, 'bad_train', 'Tågnumret är bara siffror')
      await db.from('watch_devices').update({ follow_train: train, follow_until: train ? new Date(Date.now() + 12 * 3_600_000).toISOString() : null }).eq('id', who.deviceId)
      return json({ ok: true })
    }

    const key = Deno.env.get('TRAFIKVERKET_API_KEY')
    if (!key) return fail(500, 'no_key', 'Nyckeln till Trafikverket saknas på servern')

    if (action === 'train') {
      const train = String(body.train ?? '')
      if (!/^\d{1,6}$/.test(train)) return fail(400, 'bad_train', 'Tågnumret är bara siffror')
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null
      // Utan datum: i går och i dag, så att nattåg som gick i går kväll kommer med
      const from = date || addDays(today, -1), to = date || today
      const [st, data] = await Promise.all([loadStatic(key), loadTrains(key, [train], from, to)])
      const now = Date.now()
      const run = pickRun(groupRuns(data[train].rows), date ? { date } : {}, now)
      if (!run) return fail(404, 'not_found', date ? `Tåg ${train} finns inte ${date}` : `Tåg ${train} hittades inte i går eller i dag`)
      return json(await fullStatus(key, run, data[train], st, now, { handled: who.handled }))
    }

    if (action === 'mine') {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : today
      const { titles, legs, breaks } = await mineFor(key, who, date)
      // push: servern har levererat notiser till den här klockan, så klockan behöver inga egna påminnelser
      return json({ date, tours: titles, ...tourState(legs), trains: legs, breaks, fetchedAt: new Date().toISOString(), push: who.push ?? false })
    }

    // Köksskärmen: hur dagen ligger till för den i hushållet som kör tåg. Bara inloggade, och bara i ett hushåll man själv är med i,
    // så den andra vårdnadshavarens hushåll ser aldrig något.
    if (action === 'home') {
      if (who.kind !== 'user') return fail(403, 'forbidden', 'Bara på webben')
      const hh = String(body.household_id || '')
      if (!who.members.some((m) => m.household_id === hh)) return fail(403, 'forbidden', 'Inte med i hushållet')
      const { data: ms } = await db.from('members').select('id, household_id').eq('household_id', hh)
      const ids = (ms ?? []).map((m) => m.id)
      const { data: regs } = ids.length ? await db.from('tour_registers').select('member_id').in('member_id', ids) : { data: [] }
      const drivers = [...new Set((regs ?? []).map((r) => r.member_id))]
      const now = Date.now()
      const people = await Promise.all(drivers.map(async (id) => {
        const m = { id, household_id: hh }
        const mine = await mineFor(key, { kind: 'user', members: [m] }, today)
        const span = tourSpan(mine.tours, today, localDay)
        return { member_id: id, tours: span?.titles ?? [], ...homeDay({ trains: mine.legs, breaks: mine.breaks }, span, now) }
      }))
      return json({ date: today, people, fetchedAt: new Date().toISOString() })
    }

    return fail(400, 'action', 'Okänd åtgärd')
  } catch (e) {
    if (e instanceof ApiError) return fail(502, 'trafikverket', e.message)
    console.error('min-tur', (e as Error)?.message)
    return fail(500, 'server', 'Något gick fel på servern')
  }
})
