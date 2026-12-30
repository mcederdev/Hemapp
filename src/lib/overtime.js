// Övertid enligt kollektivavtalet (Mom 7):
// Vardag mån–fre 06–20 (ej helgdag): fast månadslön / 94 per timme. Annan tid: lön / 72.
// Arbetsfria vardagar samt midsommar-, jul- och nyårsafton räknas som annan tid. Under 15 minuter i följd ersätts inte.
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, month - 1, day, 12)
}
const plus = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return ymd(x) }
const satBetween = (y, m, from) => { for (let d = from; d < from + 7; d++) { const x = new Date(y, m - 1, d, 12); if (x.getDay() === 6) return ymd(x) } }

const cache = {}
// Svenska helgdagar och aftnar som räknas som annan tid
export function redDays(y) {
  if (cache[y]) return cache[y]
  const e = easter(y)
  const midsommardag = satBetween(y, 6, 20)
  const set = new Set([`${y}-01-01`, `${y}-01-06`, `${y}-05-01`, `${y}-06-06`, `${y}-12-24`, `${y}-12-25`, `${y}-12-26`, `${y}-12-31`,
    plus(e, -2), plus(e, 1), plus(e, 39), midsommardag, plus(new Date(midsommardag + 'T12:00'), -1), satBetween(y, 10, 31)])
  return (cache[y] = set)
}
export const isRed = (dayStr) => redDays(Number(dayStr.slice(0, 4))).has(dayStr)

// Delar upp ett pass i minuter "vardag 06–20" och "annan tid"
// kvartsMin: minuter av övertiden som låg i kvartstid. Kvartstiden är redan betald med ¼,
// så de minuterna ger övertid för ¾ (lönespec 8 mars 2026: 70 min i kvartstid = 0,88 h).
export const KVARTS_FACTOR = 0.75
export function splitOvertime(start, end, { freeDay = false, minMinutes = 15, kvartsMin = 0 } = {}) {
  let day = 0, other = 0
  for (let t = new Date(start); t < end;) {
    const next = new Date(t); next.setSeconds(0, 0)
    const h = t.getHours()
    // nästa gräns: 06:00, 20:00 eller midnatt
    if (h < 6) next.setHours(6, 0) ; else if (h < 20) next.setHours(20, 0); else { next.setDate(next.getDate() + 1); next.setHours(0, 0) }
    const stop = next < end ? next : end
    const mins = Math.round((stop - t) / 60000)
    const wd = t.getDay(), ds = ymd(t)
    const weekday = wd >= 1 && wd <= 5 && !isRed(ds) && !freeDay
    if (weekday && h >= 6 && h < 20) day += mins; else other += mins
    t = stop
  }
  const total = day + other
  if (total < minMinutes || total <= 0) return { day: 0, other: 0, total: 0, short: true }
  const kv = Math.min(Math.max(Number(kvartsMin) || 0, 0), total)
  if (!kv) return { day, other, total }
  // Avdraget för kvartstiden fördelas på vardag och annan tid efter hur stor del var och en är
  const f = 1 - ((1 - KVARTS_FACTOR) * kv) / total
  return { day: day * f, other: other * f, total: total * f, kvarts: kv, clock: total }
}

export const hours2 = (mins) => Math.round((mins / 60) * 100 + 1e-9) / 100
export const rates = (s) => ({ day: Number(s?.salary) / Number(s?.div_day || 94), other: Number(s?.salary) / Number(s?.div_other || 72) })
export function overtimePay(split, s) {
  if (!Number(s?.salary)) return 0
  const r = rates(s)
  // SJ avrundar timmarna till två decimaler före uträkningen (0,875 h blir 0,88 h)
  return hours2(split.day) * r.day + hours2(split.other) * r.other
}
export const fmtH = (mins0) => { const mins = Math.round(mins0); const h = Math.floor(mins / 60), m = mins % 60; return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min` }

// Näst sista dagen i månaden
export function reportDay(dayStr) {
  const [y, m] = dayStr.split('-').map(Number)
  return ymd(new Date(y, m, -1, 12))
}

// ── OB och storhelg (§ 10 Mom 1 och Mom 1.5) ──────────────────────────────
// Betalas bara för ordinarie arbetstid. Övertid (extrapass eller när man blir kvar) ger aldrig OB eller storhelg.
// Belopp per timme, semestertillägg ingår. Nyaste perioden först. Lägg till en ny rad överst när avtalet räknas upp,
// så räknas äldre månader kvar med sina egna belopp. Avtalsperioden går ut 2027-04-30.
export const OB_PERIODS = [
  { from: '2026-05-01', enkel: 24.54, kval: 54.76, storhelg: 123.06 },
  { from: '2025-05-01', enkel: 23.82, kval: 53.20, storhelg: 119.53 }
]
const OB_KNOWN_UNTIL = '2027-04-30'
export const OB_RATES = OB_PERIODS[0]
// Beloppen som gällde en viss dag. Före den äldsta perioden används den äldsta (se obRateKnown).
export const obRates = (dayStr) => OB_PERIODS.find((p) => dayStr >= p.from) || OB_PERIODS[OB_PERIODS.length - 1]
// Vet vi beloppen för dagen? Annars är summan uppskattad.
export const obRateKnown = (dayStr) => dayStr >= OB_PERIODS[OB_PERIODS.length - 1].from && dayStr <= OB_KNOWN_UNTIL

const at = (dayStr, h) => new Date(`${dayStr}T${pad(h)}:00`)
const shift = (dayStr, n) => plus(new Date(dayStr + 'T12:00'), n)
const sunOrHoliday = (dayStr) => new Date(dayStr + 'T12:00').getDay() === 0 || isRed(dayStr)
// Vardag = mån–fre som inte är helgdag eller afton
const isWeekday = (dayStr) => { const wd = new Date(dayStr + 'T12:00').getDay(); return wd >= 1 && wd <= 5 && !isRed(dayStr) }
const nextWeekday = (dayStr) => { let d = shift(dayStr, 1); while (!isWeekday(d)) d = shift(d, 1); return d }
// Från kl 19 dagen före till kl 07 närmast följande vardag
const eveToWeekday = (dayStr) => [at(shift(dayStr, -1), 19), at(nextWeekday(dayStr), 7)]

const obCache = {}
function obWindows(y) {
  if (obCache[y]) return obCache[y]
  const e = easter(y), ed = ymd(e)
  const midsommarafton = shift(satBetween(y, 6, 20), -1)
  const storhelg = [
    [at(shift(ed, -3), 19), at(shift(ed, 2), 7)], // dagen före långfredagen kl 19 – dagen efter annandag påsk kl 07
    ...[shift(ed, 48), midsommarafton, `${y}-12-24`, `${y}-12-31`].map(eveToWeekday), // pingst-, midsommar-, jul-, nyårsafton
    [at(`${y}-06-06`, 0), at(`${y}-06-07`, 0)], // nationaldagen
  ]
  const kval = [`${y}-01-06`, `${y}-05-01`, shift(ed, 39)].map(eveToWeekday) // trettondagen, första maj, Kristi himmelsfärd
  return (obCache[y] = { storhelg, kval })
}
const inAny = (t, list) => list.some(([a, b]) => t >= a && t < b)

// Vilket tillägg gäller just den här minuten: 'storhelg', 'kval', 'enkel' eller null
export function obKind(t) {
  const y = t.getFullYear()
  const w = [obWindows(y), obWindows(y - 1)]
  if (w.some((x) => inAny(t, x.storhelg))) return 'storhelg'
  if (w.some((x) => inAny(t, x.kval))) return 'kval'
  const wd = t.getDay(), h = t.getHours(), ds = ymd(t)
  if ((wd === 5 && h >= 19) || wd === 6 || wd === 0 || (wd === 1 && h < 7)) return 'kval'
  if (!sunOrHoliday(ds) && sunOrHoliday(shift(ds, -1)) && sunOrHoliday(shift(ds, 1))) return 'kval' // klämdag
  if (h >= 22 || h < 6) return 'kval'
  if (h >= 19) return 'enkel'
  return null
}

// Minuter per tillägg för ett ordinarie pass. skip = övertidsintervall [start, slut] som inte ger OB.
// weight(t) ger andel av minuten som räknas (1 = arbete, 0,25 = kvartstid, 0 = obetald vila), marks = tider där den ändras.
// Tillägget byter bara på hela timmar, så passet räknas i bitar fram till nästa timme eller gräns i stället för minut för minut.
export function splitOb(start, end, skip = [], weight = null, marks = []) {
  const out = { enkel: 0, kval: 0, storhelg: 0 }
  const cuts = [...skip.flat(), ...marks].map(Number).sort((a, b) => a - b)
  const stop = Number(end)
  for (let t = Number(start); t < stop;) {
    const d = new Date(t)
    const hour = t + 3600000 - (d.getMinutes() * 60000 + d.getSeconds() * 1000 + d.getMilliseconds())
    const next = Math.min(stop, hour, cuts.find((c) => c > t) ?? Infinity)
    const mins = Math.ceil((next - t) / 60000)
    const w = skip.length && inAny(d, skip) ? 0 : weight ? weight(d) : 1
    if (w) { const k = obKind(d); if (k) out[k] += w * mins }
    t += mins * 60000
  }
  return out
}

// ── Överliggning: tur över natten där man sover på annan ort ──
// Känns igen som jobbpass som går över midnatt och är minst 12 timmar.
export const isLayover = (start, end) => !!end && end - start >= 12 * 3600000 && ymd(start) !== ymd(end)
// Kvartstid betalas med ¼ av tiden men ger ingen OB (stämt mot lönespec nov 2026: 28/11 2,97 h = bara 08:14–11:10)
export const KVARTSTID = 0
// Turlistan ändras varje månad: tider sparas per månad och tur, t.ex. "2026-11 M1L494"
export const tourKey = (start, title) => `${ymd(start).slice(0, 7)} ${title}`
const atTime = (dayStr, hhmm) => new Date(`${dayStr}T${hhmm}`)
// Delar upp en överliggning: arbete, kvartstid (¼) och obetald vila. Varje bit är [från, till, OB-vikt, sort].
// tour = { end1: 'HH:MM' när turen slutar dag 1, start2: 'HH:MM' när den börjar dag 2 }. Utan tider antas vila 22–06.
export function layoverParts(start, end, tour) {
  const d1 = ymd(start), d2 = ymd(end)
  // Slut dag 1 före turstart (t.ex. 00:00) betyder efter midnatt
  const end1 = atTime(d1, tour?.end1 || '22:00'), start2 = atTime(d2, tour?.start2 || '06:00')
  if (end1 <= start) end1.setDate(end1.getDate() + 1)
  const n22 = atTime(d1, '22:00'), n06 = atTime(d2, '06:00')
  return [
    [start, end1, 1, 'arbete'],
    [end1, n22, KVARTSTID, 'kvartstid'], // turslut före 22 → kvartstid till 22
    [n22 > end1 ? n22 : end1, n06 < start2 ? n06 : start2, 0, 'obetalt'], // obetald vila
    [n06, start2, KVARTSTID, 'kvartstid'], // 06 → turstart dag 2 är kvartstid
    [start2, end, 1, 'arbete'],
  ].filter(([a, b]) => b > a)
}
export function shiftOb(start, end, skip = [], tour = undefined) {
  if (tour === undefined || !isLayover(start, end)) return splitOb(start, end, skip)
  const parts = layoverParts(start, end, tour)
  return splitOb(start, end, skip, (t) => { const p = parts.find(([a, b]) => t >= a && t < b); return p ? p[2] : 0 }, parts.flatMap(([a, b]) => [a, b]))
}

export const obPay = (sp, r = OB_RATES) => (sp.enkel * r.enkel + sp.kval * r.kval + sp.storhelg * r.storhelg) / 60

// Sammanställning per månad ('YYYY-MM'): OB från schemalagda jobbpass och övertid.
// Minuter som också ligger som övertid ger ingen OB (t.ex. ett extrapass som finns i schemat).
// Övertid under 6 minuter (1–5 min) kan döljas i Övertid. Den sparas och räknas ändå, och syns för sig.
export const SHORT_OT_MIN = 6
export const otMinutes = (o) => Math.round((new Date(o.ends_at ?? o.end) - new Date(o.starts_at ?? o.start)) / 60000)
export const isShortOt = (o) => { const n = otMinutes(o); return n > 0 && n < SHORT_OT_MIN }
export function monthlyTotals(shifts, overtime, s, minMinutes = 15, tours = {}) {
  const out = {}
  const m = (key) => (out[key] ||= { enkel: 0, kval: 0, storhelg: 0, ob: 0, shifts: 0, otDay: 0, otOther: 0, ot: 0, otCount: 0, otShort: 0, otShortMin: 0, otShortDay: 0, otShortOther: 0, otShortCount: 0 })
  const skip = overtime.map((o) => [new Date(o.starts_at), new Date(o.ends_at)])
  for (const sh of shifts) {
    if (!sh.end || sh.end <= sh.start) continue
    const lay = isLayover(sh.start, sh.end)
    const sp = shiftOb(sh.start, sh.end, skip.filter(([a, b]) => a < sh.end && b > sh.start), lay ? (tours[tourKey(sh.start, sh.title)] || null) : undefined)
    const x = m(ymd(sh.start).slice(0, 7))
    x.enkel += sp.enkel; x.kval += sp.kval; x.storhelg += sp.storhelg; x.ob += obPay(sp, obRates(ymd(sh.start))); x.shifts++
    if (lay && !tours[tourKey(sh.start, sh.title)]) (x.missing ||= new Set()).add(sh.title)
  }
  for (const o of overtime) {
    const st = new Date(o.starts_at)
    const sp = splitOvertime(st, new Date(o.ends_at), { freeDay: o.free_day, minMinutes, kvartsMin: o.kvarts_min })
    if (sp.short) continue
    const x = m(ymd(st).slice(0, 7))
    x.otDay += sp.day; x.otOther += sp.other; x.ot += overtimePay(sp, s); x.otCount++
    // Korta övertider (1–5 min) räknas med men hålls isär, så att de kan döljas och visas för sig
    if (isShortOt(o)) { x.otShort += overtimePay(sp, s); x.otShortMin += sp.day + sp.other; x.otShortDay += sp.day; x.otShortOther += sp.other; x.otShortCount++ }
  }
  return out
}
