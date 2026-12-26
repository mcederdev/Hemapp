// Från schemafilen (.ics) till jobbpass: { start, end, title }
import { parseIcs } from './ics.js'
import { occurrences } from './rrule.js'
import { baseTour } from './turregister.js'

// Alla pass med tider (inte heldagshändelser). Återkommande händelser vecklas ut ett år framåt och bakåt.
export function eventsFromIcs(text) {
  const out = []
  for (const e of parseIcs(text)) {
    if (e.allDay || !e.end || e.end <= e.start) continue
    const len = e.end - e.start
    if (!e.rrule) { out.push({ start: e.start, end: e.end, title: e.title.trim() }); continue }
    const from = new Date(e.start); const to = new Date(e.start); to.setFullYear(to.getFullYear() + 1)
    for (const st of occurrences(e.start, e.rrule, from, to, e.exdates)) out.push({ start: st, end: new Date(st.getTime() + len), title: e.title.trim() })
  }
  // Samma pass två gånger (t.ex. två exporter i samma fil) räknas en gång
  const seen = new Set()
  return out.filter((e) => { const k = `${e.title}|${+e.start}`; if (seen.has(k)) return false; seen.add(k); return true }).sort((a, b) => a.start - b.start)
}

// Gissar hur jobbpassen börjar: de första tre tecknen som flest pass delar, om titeln ser ut som en tur (bokstäver + siffror)
export function guessPrefix(events) {
  const count = {}
  for (const e of events) {
    const t = e.title.toUpperCase().replace(/\s+/g, '')
    if (/^[A-ZÅÄÖ0-9]{2,}\d/.test(t) && /[A-Z]/.test(t)) count[t.slice(0, 3)] = (count[t.slice(0, 3)] || 0) + 1
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
}

// Jobbpass: titeln börjar med prefixet eller finns som tur i ett inläst turregister
export function pickShifts(events, prefix, regs = {}) {
  const pre = prefix.trim().toUpperCase()
  const inReg = (e) => {
    const reg = regs[ymdLocal(e.start).slice(0, 7)]
    return !!reg?.tours?.some((t) => baseTour(t.name) === baseTour(e.title))
  }
  return events.filter((e) => (pre && e.title.toUpperCase().replace(/\s+/g, '').startsWith(pre)) || inReg(e))
}

const pad = (n) => String(n).padStart(2, '0')
export const ymdLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const monthName = (key) => new Date(`${key}-15T12:00`).toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' })
