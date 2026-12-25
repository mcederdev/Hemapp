// Söndagsgenomgången: vilken vecka den gäller och om den är gjord
import { addDays, startOfWeek, parseDay } from './dates.js'

// Från fredag gäller den nästa vecka, annars resten av den här. Ger dagarna från och med idag.
export function reviewDays(t) {
  const wd = parseDay(t).getDay() // 0 = söndag
  const monday = wd === 0 || wd >= 5 ? addDays(startOfWeek(t), 7) : startOfWeek(t)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => d >= t)
}
const KEY = 'reviewDone'
export const reviewed = (t) => { try { return localStorage.getItem(KEY) === startOfWeek(reviewDays(t)[0]) } catch { return false } }
export const markReviewed = (t) => { try { localStorage.setItem(KEY, startOfWeek(reviewDays(t)[0])) } catch { /* privat läge */ } }
// Rutan på Idag visas på söndagar tills veckan är genomgången
export const offerReview = (t) => parseDay(t).getDay() === 0 && !reviewed(t)
