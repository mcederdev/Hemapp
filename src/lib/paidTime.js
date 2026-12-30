// Betald arbetstid per månad: ordinarie tid ur schemat (med turregistret när det finns), kvartstid och övertid.
// Tursnittet är 7 h 36 min per dag, 144 timmar per månad.
import { absMin } from './turregister.js'
import { isLayover, layoverParts, tourKey } from './overtime.js'

export const TURSNITT_DAY = 7 * 60 + 36
export const TURSNITT_MONTH = 144 * 60
const WEIGHT = { arbete: 1, kvartstid: 0.25, obetalt: 0 }
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const atMin = (dayStr, m) => { const [y, mo, d] = dayStr.split('-').map(Number); return new Date(y, mo - 1, d, 0, m) }

// Passets bitar som [från, till, sort]. source säger var uppdelningen kommer ifrån.
export function shiftPieces(t, tours = {}) {
  const { shift: sh, plan, day } = t
  if (plan && !plan.missingDay2 && plan.segments.length) {
    // Turregistret: allt mellan turstart och turslut är betalt, utom obetald tid (0) och kvartstid (¼)
    const segs = plan.segments.map((s) => ({ type: s.type, a: absMin(s, day, 's'), b: absMin(s, day, 'e') }))
    const first = Math.min(...segs.map((s) => s.a)), last = Math.max(...segs.map((s) => s.b))
    const rest = segs.filter((s) => s.type === 'kvartstid' || s.type === 'obetalt').sort((x, y) => x.a - y.a)
    const out = []
    let at = first
    for (const r of rest) {
      const a = Math.max(r.a, at)
      if (a > at) out.push([atMin(day, at), atMin(day, a), 'arbete'])
      if (r.b > a) out.push([atMin(day, a), atMin(day, r.b), r.type])
      at = Math.max(at, r.b)
    }
    if (last > at) out.push([atMin(day, at), atMin(day, last), 'arbete'])
    return { pieces: out, source: 'register' }
  }
  if (isLayover(sh.start, sh.end)) {
    const tour = tours[tourKey(sh.start, sh.title)]
    return { pieces: layoverParts(sh.start, sh.end, tour || null).map(([a, b, , kind]) => [a, b, kind]), source: tour ? 'layover' : 'guess' }
  }
  return { pieces: [[sh.start, sh.end, 'arbete']], source: 'calendar' }
}

// Minuter av [a, b] som inte täcks av någon av spannen (övertid räknas för sig och inte två gånger)
function outside(a, b, spans) {
  let left = [[+a, +b]]
  for (const [s, e] of spans) {
    left = left.flatMap(([x, y]) => (e <= x || s >= y ? [[x, y]] : [[x, Math.min(y, s)], [Math.max(x, e), y]].filter(([p, q]) => q > p)))
  }
  return left.reduce((n, [x, y]) => n + (y - x) / 60000, 0)
}

// Bitarna för en tjänst ur IVU (work_duties)
export function dutyPieces(d) {
  if (d.kind === 'franvaro') return []
  return (d.segments || []).filter((x) => x.e > x.s).map((x) => [atMin(d.day, x.s), atMin(d.day, x.e), WEIGHT[x.type] != null ? x.type : 'arbete'])
}

// tourList = shiftTours(...) ur kalendern, duties = rader ur work_duties (IVU), overtime = övertidsrader.
// En dag som finns i IVU räknas därifrån, annars från kalendern.
// Ger { 'YYYY-MM': { paid, ordinary, kvartsClock, kvartsPaid, ot, shifts, days, register, unsure, other, absent } } i minuter.
// Övertid ligger ovanpå: minuter som är övertid räknas bara som övertid (en sen ankomst in i kvartstid blir hel tid, ¼ + ¾).
export function paidByMonth(tourList, overtime = [], tours = {}, duties = []) {
  const out = {}
  const m = (k) => (out[k] ||= { paid: 0, ordinary: 0, kvartsClock: 0, kvartsPaid: 0, ot: 0, shifts: 0, days: new Set(), register: 0, unsure: 0, other: 0, absent: 0 })
  const spans = overtime.map((o) => [+new Date(o.starts_at), +new Date(o.ends_at)]).filter(([a, b]) => b > a)
  const ivuDays = new Set(duties.map((d) => d.day))
  const add = (day, pieces) => {
    const x = m(day.slice(0, 7))
    x.shifts++
    x.days.add(day)
    for (const [a, b, kind] of pieces) {
      const mins = outside(a, b, spans)
      x.ordinary += mins * WEIGHT[kind]
      if (kind === 'kvartstid') { x.kvartsClock += mins; x.kvartsPaid += mins * WEIGHT.kvartstid }
    }
    return x
  }
  for (const d of duties) {
    if (d.kind === 'franvaro') { m(d.day.slice(0, 7)).absent++; continue }
    const x = add(d.day, dutyPieces(d))
    x.register++
    if (d.kind === 'annan') x.other++
  }
  for (const t of tourList) {
    if (!t.shift.end || t.shift.end <= t.shift.start) continue
    const day = ymd(t.shift.start)
    if (ivuDays.has(day)) continue
    const { pieces, source } = shiftPieces(t, tours)
    const x = add(day, pieces)
    if (source === 'register') x.register++
    if (source === 'guess') x.unsure++
  }
  for (const [a, b] of spans) m(ymd(new Date(a)).slice(0, 7)).ot += (b - a) / 60000
  for (const x of Object.values(out)) { x.paid = x.ordinary + x.ot; x.days = x.days.size }
  return out
}

// Summerar månader (t.ex. ett år)
export function sumMonths(list) {
  const s = { paid: 0, ordinary: 0, kvartsClock: 0, kvartsPaid: 0, ot: 0, shifts: 0, days: 0, register: 0, unsure: 0, other: 0, absent: 0, months: list.length }
  for (const x of list) for (const k of Object.keys(s)) if (k !== 'months') s[k] += x[k]
  return s
}
