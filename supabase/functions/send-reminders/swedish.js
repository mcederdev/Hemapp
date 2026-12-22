// Kalendern i svensk tid. Servern går i UTC, men "varje måndag 08:00" ska vara 08:00 i Sverige både
// sommar och vinter. Därför räknas upprepningarna med svensk väggklocka och görs om till riktig tid efteråt.
import { occurrences } from './rrule.js'

const TZ = 'Europe/Stockholm'
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
const HOUR = 3600000

// Tidpunkt -> svensk väggklocka som siffror (ms, räknat som om den vore UTC)
const wallMs = (d) => {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}
// Date vars lokala fält (getHours osv.) visar svensk väggklocka, oavsett var koden körs
const toWall = (d) => { const u = new Date(wallMs(d)); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds()) }
const fromMs = (ms) => {
  let t = ms - (wallMs(new Date(ms)) - ms)
  t += ms - wallMs(new Date(t))
  return new Date(t)
}
const wallFields = (w) => Date.UTC(w.getFullYear(), w.getMonth(), w.getDate(), w.getHours(), w.getMinutes(), w.getSeconds())
const fromWall = (w) => fromMs(wallFields(w))

// Midnatt i Sverige för en dag ('YYYY-MM-DD'), plus dagar
export const localDay = (day, plus = 0) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + plus); return fromMs(d.getTime()) }

// UNTIL med Z är UTC och måste också göras om till svensk väggklocka
const localUntil = (rrule) => rrule && rrule.replace(/UNTIL=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/i, (_, y, mo, d, h, mi, s) =>
  'UNTIL=' + new Date(wallMs(new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)))).toISOString().slice(0, 19).replace(/[-:]/g, ''))

// Tillfällen { start, end } som börjar i eller pågår under [from, to)
export function spans(e, from, to) {
  const s = toWall(new Date(e.starts_at)), en = e.ends_at ? toWall(new Date(e.ends_at)) : null
  const dur = en ? wallFields(en) - wallFields(s) : 0
  // Två timmars marginal runt fönstret, sedan exakt urval på riktiga tidpunkter (klockan ställs om inom marginalen)
  const a = toWall(new Date(from.getTime() - Math.max(0, dur) - 2 * HOUR)), b = toWall(new Date(to.getTime() + 2 * HOUR))
  return occurrences(s, localUntil(e.rrule), a, b, e.exdates?.map((d) => toWall(new Date(d))))
    .map((w) => ({ start: fromWall(w), end: dur > 0 ? fromMs(wallFields(w) + dur) : null }))
    .filter((o) => o.start < to && (o.start >= from || (o.end && o.end > from)))
}

const time = (d) => d.toLocaleTimeString('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

// Raderna i morgonnotisen för dagen [start, end)
export function dayLines(events, start, end) {
  const list = events.flatMap((e) => spans(e, start, end).map((o) => ({ e, ...o })))
  const before = (x) => !x.e.all_day && x.start < start
  const cont = list.some(before)
  return list.filter((x) => !(cont && x.e.all_day && x.e.title.trim().toLowerCase() === 'dag2')).map((x) =>
    x.e.all_day ? `${x.e.title} (heldag)`
      : before(x) ? (x.end >= end ? `${x.e.title} (hela dagen)` : `Dag2 ${x.e.title} till ${time(x.end)}`)
      : `${time(x.start)}${x.end ? '–' + time(x.end) : ''} ${x.e.title}`).sort()
}
