// Övertidsförslag från tågdata: jobbpass i kalendern → tur i turregistret → tågens verkliga ankomst.
// Bara i appen (räknar med telefonens tid). Själva regeln för förseningar finns i turregister.js.
import { tourPlan, tourTrains, delayOvertime, layoverTimes } from './turregister.js'

const pad = (n) => String(n).padStart(2, '0')
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at = (dayStr, minutes) => { const [y, m, d] = dayStr.split('-').map(Number); return new Date(y, m - 1, d, 0, minutes) }

// regRows = rader ur tour_registers → { 'YYYY-MM': reg }
export const regsByMonth = (regRows) => Object.fromEntries((regRows || []).map((r) => [r.month, r]))

// Minuter sent vid ankomst. Trafikverkets annonserade tid går före turens tid.
export function delayOf(row) {
  if (!row?.act_arr) return null
  const planned = row.tv_adv_arr ? new Date(row.tv_adv_arr) : row.arr_day && row.adv_arr ? at(row.arr_day, Number(row.adv_arr.slice(0, 2)) * 60 + Number(row.adv_arr.slice(3, 5))) : null
  return planned ? Math.round((new Date(row.act_arr) - planned) / 60000) : null
}

// Varje jobbpass med sin tur och sina tåg (med verkliga tider när de finns)
export function shiftTours(shifts, regs, trainRows) {
  const byKey = new Map((trainRows || []).map((r) => [`${r.train}|${r.dep_day}`, r]))
  return shifts.filter((sh) => sh.end).map((sh) => {
    const d1 = ymd(sh.start), d2 = ymd(sh.end)
    const plan = tourPlan(regs, sh.title, d1, d2, sh.start.getHours() * 60 + sh.start.getMinutes())
    const trains = tourTrains(plan).map((t) => {
      const row = byKey.get(`${t.train}|${t.depDay}`)
      return { ...t, row, delay: delayOf(row), canceled: !!row?.canceled }
    })
    return { shift: sh, day: d1, endDay: d2, plan, trains, hasRegister: !!regs[d1.slice(0, 7)] }
  })
}

// Sent tåg till Malmö C får en extra minut: Trafikverket klockar ankomsten en bit före plattformen (Magnus 2027-01-01).
// Bara Malmö och bara när tåget är sent. Minuten räknas in i förseningen, även i motiveringen (5 min enligt Trafikverket = "försenat 6 min").
export const EXTRA_AT = { MC: 1 }

// Förslag: [{ key, day, train, delay, kind, start, end, minutes, shift, reason }]. reason = orsaken enligt Trafikverket. existing = befintlig övertid (för att inte föreslå samma igen).
export function trainSuggestions(tours, existing = [], dismissed = []) {
  const taken = new Set(existing.map((o) => new Date(o.starts_at).getTime()))
  const skip = new Set(dismissed)
  const out = []
  for (const t of tours) {
    if (!t.plan) continue
    const delays = Object.fromEntries(t.trains.filter((x) => x.delay > 0).map((x) => [x.train, x.delay]))
    if (!Object.keys(delays).length) continue
    for (const x of delayOvertime(t.plan, t.day, delays, EXTRA_AT)) {
      const start = at(t.day, x.from), end = at(t.day, x.to)
      const key = `${t.day}|${x.train}|${x.from}`
      if (taken.has(start.getTime()) || skip.has(key)) continue
      const reason = t.trains.find((y) => y.train === x.train)?.row?.reason || null
      out.push({ key, day: t.day, train: x.train, delay: x.delay, kind: x.kind, start, end, minutes: x.to - x.from, kvartsMin: x.kvarts || 0, extra: x.extra || 0, shift: t.shift, reason })
    }
  }
  return out.sort((a, b) => b.start - a.start)
}

// Överliggningstider ur registret för pass som saknar egna tider: { 'YYYY-MM M1L548': { end1, start2, auto } }
export function autoLayovers(tours, tourKey) {
  const out = {}
  for (const t of tours) {
    if (t.day === t.endDay) continue
    const v = layoverTimes(t.plan, t.day)
    if (v) out[tourKey(t.shift.start, t.shift.title)] = v
  }
  return out
}

// Texten i Anteckning när ett förslag läggs till = motiveringen i IVU, t.ex. "Tåg 545 försenat 4 min, signalfel i Lund".
// Ingen "efter turslut" o.d.: det framgår av kategorin som väljs i IVU (Magnus 2026-12-30).
// reason = orsaken som Magnus bekräftat eller skrivit (Trafikverkets som förval).
export const suggestionNote = (x, reason = x.reason) => {
  const r = (reason || '').trim().replace(/[.\s]+$/, '')
  return `Tåg ${x.train} försenat ${x.delay} min${r ? `, ${r[0].toLowerCase()}${r.slice(1)}` : ''}`
}
