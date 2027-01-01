// Ankomsttid från tågets position och fart (TrainPosition), i skuggläge.
// Testet 1/1 2027 på 33 riktiga X2-ankomster: medelvärdet av dagens uträkning (arrivalEta) och en uträkning från
// sträcka och fart gav notisen 5–7 min före i 26 fall av 33 (i dag 24), under 5 min i 2 (3) och 8+ min i 0 (3).
// Det var bara en kväll, så servern räknar nu på båda sätten och sparar när notisen hade gått (push_state.shadow),
// medan notisen fortfarande går på dagens regel. Byt först när en vecka på Magnus egna tåg visar samma sak.

import { arrivalEta, stopKey } from './push.js'
import { servedRows } from './live.js'

const MIN = 60_000
const T = (s) => (s ? Date.parse(s) : NaN)
const actualOf = (r) => T(r.TimeAtLocationWithSeconds || r.TimeAtLocation)
const plannedOf = (r) => T(r.AdvertisedTimeAtLocation)
const isArrival = (r) => r.ActivityType === 'Ankomst'

const BRAKE = 0.5            // m/s², inbromsningen in mot perrongen
const PHYSICS_LAG = MIN      // sträcka och fart ensam kom ungefär en minut för tidigt (kurvor, tidig inbromsning)
const MAX_OFF_TRACK = 3      // km: ligger positionen längre än så från sträckan är det fel sträcka
const MAX_POS_AGE = 90_000   // äldre position än så används inte
const MIN_SPEED = 20         // km/h: långsammare än så säger farten inget om ankomsten
const FIRE_AT = 6.5 * MIN    // samma gräns som pushAlerts
const SHADOW_DAYS = 8

const km = (a, b) => {
  const kx = 111.32 * Math.cos(a.lat * Math.PI / 180)
  return Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * 110.57)
}

/** Sträckan som en linje genom driftplatserna: [{ sig, lon, lat, d (km från början) }] */
export function routeLine(route, stations) {
  const out = []
  for (const r of route || []) {
    const s = stations?.[r.sig]
    if (!s || s.lon == null || s.lat == null || out.at(-1)?.sig === r.sig) continue
    const p = { sig: r.sig, lon: s.lon, lat: s.lat, d: 0 }
    if (out.length) p.d = out.at(-1).d + km(out.at(-1), p)
    out.push(p)
  }
  return out
}

/** Hur långt längs linjen en punkt ligger: { d (km), off (km från linjen) } */
export function alongLine(line, point) {
  let best = null
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], kx = 111.32 * Math.cos(a.lat * Math.PI / 180)
    const bx = (b.lon - a.lon) * kx, by = (b.lat - a.lat) * 110.57, px = (point.lon - a.lon) * kx, py = (point.lat - a.lat) * 110.57
    const L = bx * bx + by * by
    const t = L ? Math.max(0, Math.min(1, (px * bx + py * by) / L)) : 0
    const off = Math.hypot(px - t * bx, py - t * by)
    if (!best || off < best.off) best = { d: a.d + t * (b.d - a.d), off }
  }
  return best
}

/** Sekunder till stopp: håll farten, bromsa sedan med BRAKE. rem i meter, v i km/h. */
export function timeToStop(rem, v) {
  const ms = v / 3.6, brake = ms * ms / (2 * BRAKE)
  return rem > brake ? (rem - brake) / ms + ms / BRAKE : 2 * Math.sqrt(Math.max(0, rem) / BRAKE)
}

/**
 * Ankomsten till stationen sig från position och fart, eller null när positionen inte räcker.
 * pos: { at (ms), point: { lon, lat }, speed (km/h eller null) }
 * prev: { at, d } förra positionen längs linjen, för farten när Trafikverket utelämnar den
 * → { eta, d } (d = var tåget är längs linjen, sparas till nästa gång)
 */
export function physicsEta(line, pos, sig, { now, prev = null } = {}) {
  if (!pos?.point || !(now - pos.at <= MAX_POS_AGE) || line.length < 2) return null
  const to = line.find((p) => p.sig === sig)
  const here = alongLine(line, pos.point)
  if (!to || !here || here.off > MAX_OFF_TRACK) return null
  let v = pos.speed
  if (v == null && prev && pos.at - prev.at >= 20_000 && pos.at - prev.at <= 3 * MIN) v = Math.max(0, (here.d - prev.d) / ((pos.at - prev.at) / 3_600_000))
  if (here.d > to.d) return null
  if (v == null || v < MIN_SPEED) return { eta: null, d: here.d }
  return { eta: pos.at + timeToStop((to.d - here.d) * 1000, v) * 1000, d: here.d }
}

/** Blandningen: medelvärdet av dagens uträkning och sträcka/fart (+1 min). Saknas sträcka/fart gäller dagens. */
export const mixEta = (today, physics) => (Number.isFinite(physics) ? (today + physics + PHYSICS_LAG) / 2 : today)

/**
 * Skuggläget. För varje ankomst på min del av tåget: när dagens regel och blandningen hade skickat notisen,
 * och när tåget verkligen kom fram. Ändrar inga notiser.
 * shadow: push_state.shadow (nyckel som notisen → { today, mix, etaToday, etaMix, arr, train, sig })
 * opts: { before, fromSig, toSig, line, pos, prev, now }
 * → { shadow, prev } (prev = positionen längs linjen till nästa gång)
 */
export function shadowTick(shadow, run, opts = {}) {
  const now = opts.now ?? Date.now()
  const out = { ...(shadow || {}) }
  for (const k of Object.keys(out)) if (now - (out[k].seen ?? 0) > SHADOW_DAYS * 86_400_000) delete out[k]
  if (!run) return { shadow: out, prev: opts.prev ?? null }
  const rows = servedRows(run.rows)
  let start = 0, end = rows.length - 1
  if (opts.fromSig) { const i = rows.findIndex((r) => r.LocationSignature === opts.fromSig && !isArrival(r)); if (i >= 0) start = i }
  if (opts.toSig) { const i = rows.findIndex((r, k) => k > start && r.LocationSignature === opts.toSig && isArrival(r)); if (i >= 0) end = i }
  let prev = opts.prev ?? null
  for (const arr of rows.slice(start, end + 1)) {
    if (!isArrival(arr) || arr.Canceled || !Number.isFinite(plannedOf(arr))) continue
    const key = stopKey(run, arr)
    const e = out[key] ? { ...out[key] } : null
    if (Number.isFinite(actualOf(arr))) {
      if (e && e.arr == null) out[key] = { ...e, arr: actualOf(arr), seen: now }
      continue
    }
    const today = arrivalEta(run.rows, arr, { now, before: opts.before }).eta
    const phys = opts.line ? physicsEta(opts.line, opts.pos, arr.LocationSignature, { now, prev: opts.prev }) : null
    if (phys?.d != null && opts.pos) prev = { at: opts.pos.at, d: phys.d }
    const mix = mixEta(today, phys?.eta)
    if (today - now > 15 * MIN && mix - now > 15 * MIN) continue
    const s = e || { train: run.train, sig: arr.LocationSignature, planned: plannedOf(arr) }
    s.seen = now
    if (s.today == null && today - now <= FIRE_AT && today - now >= MIN) { s.today = now; s.etaToday = Math.round(today) }
    if (s.mix == null && mix - now <= FIRE_AT && mix - now >= MIN) { s.mix = now; s.etaMix = Math.round(mix); s.physics = Number.isFinite(phys?.eta) }
    out[key] = s
  }
  return { shadow: out, prev }
}
