// "Nu" och "Härnäst" högst upp på Idag: det som pågår och nästa sak med klockslag, idag eller imorgon.
import { expandEvents } from './events.js'

export function nowNext(events, now) {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0)
  const end = new Date(d0); end.setDate(end.getDate() + 2)
  const all = expandEvents(events, d0, end).filter((o) => !o.all_day)
  // Av flera pågående visas den som börjat senast (fotboll före hela arbetsdagen)
  const current = all.filter((o) => o.start <= now && o.end && o.end > now).sort((a, b) => b.start - a.start)[0] || null
  const next = all.filter((o) => o.start > now).sort((a, b) => a.start - b.start)[0] || null
  const mid = new Date(d0); mid.setDate(mid.getDate() + 1)
  return { current, next, tomorrow: !!next && next.start >= mid }
}
