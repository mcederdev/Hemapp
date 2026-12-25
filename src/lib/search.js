// Sök i allt: samma ord i alla listor, grupperat per sida. Alla ord man skriver måste finnas i raden.
import { expandEvents, timeOf } from './events.js'
import { prettyDay, iso } from './dates.js'

const low = (s) => String(s ?? '').toLocaleLowerCase('sv-SE')
const day = (d) => (d ? `${prettyDay(d)} ${d.slice(0, 4)}` : '')
const kr = (n) => `${Number(n).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} kr`
export const MAX = 6

// src = { events, items, lists, dishes, meals, notes, chores, messages, info, bills, costs, reminders, birthdays, pantry, meds }
// shows(sida) säger om sidan syns för den som söker. nameOf(id) ger personens namn.
export function searchAll(q, src, { now = new Date(), nameOf = () => '', shows = () => true } = {}) {
  const words = low(q).split(/\s+/).filter(Boolean)
  if (!words.length || q.trim().length < 2) return []
  const hit = (...parts) => { const s = low(parts.filter(Boolean).join(' ')); return words.every((w) => s.includes(w)) }
  const t = iso(now)
  const groups = []
  const group = (page, label, rows, show = page) => { if (rows.length && shows(show)) groups.push({ page, label, total: rows.length, rows: rows.slice(0, MAX) }) }
  const newest = (key) => (a, b) => String(b[key] || '').localeCompare(String(a[key] || ''))

  // Kommande tillfälle först (närmast överst), sedan det som varit
  const to = new Date(now); to.setFullYear(to.getFullYear() + 1)
  const ev = (src.events || []).filter((e) => hit(e.title, e.location, nameOf(e.member_id))).map((e) => {
    const next = expandEvents([e], now, to)[0]
    const at = next?.start || new Date(e.starts_at)
    return { id: e.id, title: e.title, day: iso(at), past: !next, at, sub: [day(iso(at)), !e.all_day && `kl ${timeOf(at)}`, nameOf(e.member_id), e.location].filter(Boolean).join(' · ') }
  }).sort((a, b) => a.past - b.past || (a.past ? b.at - a.at : a.at - b.at))
  group('calendar', 'Kalender', ev)
  const list = Object.fromEntries((src.lists || []).map((l) => [l.id, l.name]))
  group('shopping', 'Handla', (src.items || []).filter((x) => !x.done && hit(x.name)).map((x) => ({ id: x.id, title: x.name, sub: [x.qty, list[x.list_id]].filter(Boolean).join(' · ') })))
  group('shopping', 'Skafferi', (src.pantry || []).filter((x) => hit(x.name)).map((x) => ({ id: x.id, title: x.name, sub: [x.qty, x.place, x.best_before && `bäst före ${prettyDay(x.best_before)}`].filter(Boolean).join(' · '), view: 'pantry' })), 'shopping.pantry')
  group('chores', 'Sysslor', (src.chores || []).filter((c) => !c.done && !c.car_id && hit(c.title, nameOf(c.assigned_to))).map((c) => ({ id: c.id, title: c.title, sub: [c.due_date && prettyDay(c.due_date), nameOf(c.assigned_to)].filter(Boolean).join(' · ') })))
  const ate = (n) => (src.meals || []).filter((m) => low(m.dish) === low(n) && m.day <= t).map((m) => m.day).sort().at(-1)
  group('meals', 'Rätter', (src.dishes || []).filter((d) => hit(d.name, d.category)).map((d) => ({ id: d.id || d.name, title: d.name, sub: [d.category, ate(d.name) && `åt senast ${prettyDay(ate(d.name))}`].filter(Boolean).join(' · ') })))
  group('childinfo', 'Om barnet', (src.info || []).filter((x) => hit(x.title, x.value, nameOf(x.child_id))).map((x) => ({ id: x.id, title: `${x.title}: ${x.value}`, sub: nameOf(x.child_id) })))
  group('medicine', 'Medicin', (src.meds || []).filter((x) => hit(x.name, x.note, nameOf(x.member_id))).map((x) => ({ id: x.id, title: x.name, sub: nameOf(x.member_id) })))
  group('today', 'Lappar', (src.notes || []).filter((n) => (!n.until || n.until >= t) && hit(n.text)).map((n) => ({ id: n.id, title: n.text, sub: nameOf(n.author) })))
  group('messages', 'Meddelanden', (src.messages || []).filter((m) => hit(m.text)).sort(newest('created_at')).map((m) => ({ id: m.id, title: m.text, sub: [nameOf(m.author), m.created_at && day(iso(new Date(m.created_at)))].filter(Boolean).join(' · ') })))
  group('finance', 'Räkningar', (src.bills || []).filter((b) => hit(b.name)).sort(newest('month')).map((b) => ({ id: b.id, title: b.name, sub: [kr(b.amount), b.month && new Date(`${b.month}T12:00`).toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' })].filter(Boolean).join(' · ') })), 'finance.bills')
  group('car', 'Bilen', (src.costs || []).filter((c) => hit(c.note, c.kind_label || c.kind)).sort(newest('day')).map((c) => ({ id: c.id, title: c.note || c.kind_label || c.kind, sub: [kr(c.amount), day(c.day)].join(' · ') })), 'car.costs')
  group('reminders', 'Påminnelser', [
    ...(src.reminders || []).filter((r) => hit(r.title, r.note)).map((r) => ({ id: r.id, title: `${r.emoji || ''} ${r.title}`.trim(), sub: prettyDay(r.due_date) })),
    ...(src.birthdays || []).filter((b) => hit(b.name, 'födelsedag')).map((b) => ({ id: b.id, title: `🎂 ${b.name}`, sub: new Date(`${b.day}T12:00`).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' }) }))
  ])
  return groups
}
