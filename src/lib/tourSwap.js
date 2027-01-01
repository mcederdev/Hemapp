// Byt tur: skriv turnumret för ett jobbpass, så hämtas turens tider ur månadens turförteckning (SJ).
// Ligger för sig själv så att servern (som har en egen kopia av turregister.js) inte påverkas.
import { baseTour, findVariant, hhmm } from './turregister.js'

const pad = (n) => String(n).padStart(2, '0')
const addDays = (dayStr, n) => { const d = new Date(dayStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

// Skriver man "544", "m1l544" eller "M1L 544" blir det M1L544 (stationen från förteckningen läggs till när den saknas).
// Stora och små bokstäver spelar ingen roll.
export function tourName(input, station = '') {
  const s = String(input || '').toUpperCase().replace(/[\s-]+/g, '')
  const st = String(station || '').toUpperCase()
  if (!s) return ''
  return st && !s.startsWith(st) ? st + s : s
}

// Turen man bytt till för dagen dayStr, ur månadens förteckning. Ger start och slut som 'HH:MM'
// (endNextDay när turen slutar efter midnatt) eller { error } med en mening att visa.
// Går turen inte just den dagen enligt förteckningen används närmaste dag i månaden, och otherDay säger vilken.
/** @param {any} regs @param {string} input @param {string} dayStr */
export function swapTour(regs, input, dayStr) {
  const reg = regs?.[dayStr.slice(0, 7)]
  if (!reg) return { error: 'missing' }
  const station = reg.station || String(reg.tours?.[0]?.name || '').toUpperCase().match(/^[A-Z]+\d[A-Z]+/)?.[0] || ''
  const want = tourName(input, station)
  if (!want) return { error: 'empty' }
  const base = baseTour(want), day = Number(dayStr.slice(8, 10))
  const list = (reg.tours || []).filter((x) => (x.dag || 1) === 1 && (x.name.toUpperCase() === want || baseTour(x.name) === base))
  if (!list.length) return { error: 'notfound', name: want }
  const exact = (l) => l.find((x) => x.name.toUpperCase() === want) || l[0]
  const today = list.filter((x) => x.days?.includes(day))
  let v = today.length ? exact(today) : null, otherDay = null
  if (!v) {
    // Närmaste dag då turen går
    const near = list.flatMap((x) => (x.days || []).map((d) => ({ x, d, dist: Math.abs(d - day) }))).sort((a, b) => a.dist - b.dist || a.d - b.d)[0]
    v = near ? near.x : exact(list)
    otherDay = near ? near.d : null
  }
  const segs1 = (v.segments || []).filter((s) => s.e > s.s)
  if (!segs1.length) return { error: 'notfound', name: want }
  const start = Math.min(...segs1.map((s) => s.s)), end1 = Math.max(...segs1.map((s) => s.e))
  let end = end1, endNextDay = false
  if (end1 >= 1440) {
    // Överliggning eller nattpass: slutet ligger i dag 2-delen dagen efter
    endNextDay = true
    const next = addDays(dayStr, 1)
    const v2 = findVariant(regs, v.name, next, 2) || (otherDay && findVariant(regs, v.name, `${dayStr.slice(0, 8)}${pad(otherDay + 1)}`, 2))
      || (reg.tours || []).find((x) => x.dag === 2 && baseTour(x.name) === baseTour(v.name))
    const segs2 = (v2?.segments || []).filter((s) => s.e > s.s)
    end = segs2.length ? Math.max(...segs2.map((s) => s.e)) : 0
  }
  return { name: v.name, start: hhmm(start), end: hhmm(end), endNextDay, otherDay, segments: segs1.length }
}
