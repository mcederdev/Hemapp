// Formuläret för en händelse: tider, upprepning och vad som ska sparas när en befintlig händelse ändras.
import { iso, parseDay } from './dates.js'
import { simpleRrule } from './rrule.js'

const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const daysBetween = (a, b) => Math.round((parseDay(iso(b)) - parseDay(iso(a))) / 86400000)
const at = (day, plusDays, time) => { const d = new Date(`${day}T${time || '00:00'}`); d.setDate(d.getDate() + plusDays); return d }

// Start och slut som Date. Slutar det före starten (nattpass 21–07) är det nästa dag.
// spanDays = antal dygn en längre händelse redan sträcker sig över (behålls när den ändras).
export function eventTimes(date, time, endTime, spanDays = 0) {
  const starts = at(date, 0, time)
  if (!time) return { starts, ends: spanDays > 0 ? at(date, spanDays) : null }
  if (!endTime) return { starts, ends: null }
  if (spanDays > 0) return { starts, ends: at(date, spanDays, endTime) }
  if (endTime === time) return { starts, ends: null }
  return { starts, ends: at(date, endTime < time ? 1 : 0, endTime) }
}

export const REPEAT_KEEP = 'keep'
const SIMPLE = ['daily', 'weekdays', 'weekdays2', 'weekly', 'biweekly', 'monthly', 'yearly']
// Känner igen upprepningar som appen själv kan skapa. Allt annat (t.ex. från en .ics-fil) behålls som det är.
export function repeatOf(rrule) {
  if (!rrule) return { repeat: '', until: '' }
  const m = rrule.match(/;UNTIL=(\d{4})(\d{2})(\d{2})T235959$/)
  const until = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  const repeat = SIMPLE.find((f) => simpleRrule(f, until) === rrule)
  return repeat ? { repeat, until } : { repeat: REPEAT_KEEP, until: '' }
}

// Fyller formuläret från det tillfälle man tryckte på
export function formFromEvent(o) {
  return {
    title: o.title, date: iso(o.start), time: o.all_day ? '' : hm(o.start), endTime: !o.all_day && o.end ? hm(o.end) : '',
    member: o.member_id || null, location: o.location || '', ...repeatOf(o.rrule),
    remind: o.all_day ? 30 : o.remind_minutes ?? 0, category: o.category || '', catTouched: true
  }
}

const common = (form) => ({
  title: form.title.trim(), all_day: !form.time, member_id: form.member, location: form.location.trim() || null,
  category: form.category || null, remind_minutes: form.time ? Number(form.remind) : 0
})
// Antal dygn som ska behållas. Heldag <-> klockslag: då börjar vi om med längden.
// Ett vanligt nattpass (under ett dygn) ger 0: där avgör klockslagen om slutet är nästa dag.
const spanOf = (o, form) => {
  if (!o.end || !!o.all_day !== !form.time) return 0
  if (!o.all_day && o.end - o.start < 86400000) return 0
  return daysBetween(o.start, o.end)
}

// Ny händelse
export function newEvent(form) {
  const { starts, ends } = eventTimes(form.date, form.time, form.endTime)
  return { ...common(form), starts_at: starts.toISOString(), ends_at: ends?.toISOString() || null, rrule: simpleRrule(form.repeat, form.until) }
}

// Bara det här tillfället: en fristående kopia (serien får ett undantag för o.start)
export function oneOccurrence(o, form) {
  const { starts, ends } = eventTimes(form.date, form.time, form.endTime, spanOf(o, form))
  return { ...common(form), starts_at: starts.toISOString(), ends_at: ends?.toISOString() || null, rrule: null }
}

// Hela händelsen eller serien. Seriens första dag flyttas lika många dagar som tillfället man ändrade,
// och undantagen (borttagna tillfällen) följer med till den nya tiden.
export function wholeEvent(o, form) {
  const shift = daysBetween(o.start, parseDay(form.date))
  const move = (d) => { const x = new Date(d); x.setDate(x.getDate() + shift); return iso(x) }
  const { starts, ends } = eventTimes(move(new Date(o.starts_at)), form.time, form.endTime, spanOf(o, form))
  const out = {
    ...common(form), starts_at: starts.toISOString(), ends_at: ends?.toISOString() || null,
    rrule: form.repeat === REPEAT_KEEP ? o.rrule : simpleRrule(form.repeat, form.until)
  }
  if (starts.getTime() !== new Date(o.starts_at).getTime()) {
    if (o.exdates?.length) out.exdates = o.exdates.map((d) => at(move(new Date(d)), 0, form.time).toISOString())
    out.reminded_at = null
  }
  return out
}
