import { shows } from './menu.js'
import { guessSection } from './sections.js'

// Vad en avbockning ändrade på andra ställen, så att det går att ångra helt. Sparas i telefonen så att det
// håller även om appen startas om innan handlingen är klar.
const KEY = 'checkUndo'
const readUndo = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
const writeUndo = (v) => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(v).slice(-100)))) } catch { /* */ } }

// Bocka av en vara. Ligger samma vara i Komplettera (det som tagit slut hemma) försvinner den därifrån också.
// Är det en skafferivara (mat som sparas hemma) läggs den i skafferiet, kylen eller frysen.
export async function checkOff(items, item, lists, pantry = null) {
  items.update(item.id, { done: true })
  const undo = { refill: [] }
  const refill = lists.find((l) => l.is_refill)
  if (refill && item.list_id !== refill.id) {
    const n = item.name.trim().toLowerCase()
    for (const x of items.rows) if (x.list_id === refill.id && !x.done && x.id !== item.id && x.name.trim().toLowerCase() === n) {
      undo.refill.push({ name: x.name, list_id: x.list_id, added_by: x.added_by ?? null, section: x.section ?? null, qty: x.qty ?? null })
      items.remove(x.id)
    }
  }
  const saved = pantry && shows('shopping.pantry') ? toPantry(pantry, item) : null
  pending.set(item.id, saved)
  if (saved) undo.pantry = await saved
  writeUndo({ ...readUndo(), [item.id]: undo })
}
const pending = new Map()

// Ångra bocken: varan är inte köpt, så det som lades i skafferiet tas bort och Komplettera får tillbaka sin rad
export async function undoCheck(items, item, pantry = null) {
  items.update(item.id, { done: false })
  await pending.get(item.id)
  const all = readUndo(), u = all[item.id]
  if (!u) return
  const { [item.id]: _, ...rest } = all
  writeUndo(rest); pending.delete(item.id)
  if (u.refill?.length) items.insert(u.refill)
  if (!pantry || !u.pantry) return
  if (u.pantry.added) pantry.remove(u.pantry.added)
  else if (u.pantry.id) pantry.update(u.pantry.id, { best_before: u.pantry.best_before })
}

// Var varan hamnar hemma, och ungefär hur länge den håller (dagar). null = inte en skafferivara
// (frukt och grönt, dryck, hygien, hushåll m.m. hoppas över).
const PLACES = { 'Mejeri': ['kyl', 7], 'Kött & fisk': ['kyl', 2], 'Chark': ['kyl', 7], 'Bröd': ['skafferi', 4], 'Frys': ['frys', null], 'Skafferi': ['skafferi', null], 'Godis & snacks': ['skafferi', null] }
// Kryddor får en egen plats i skafferiet
export const SPICE = /krydd|peppar|^salt$|flingsalt|havssalt|kanel|oregano|timjan|rosmarin|paprikapulver|spiskummin|kummin|curry|chili|cayenne|lagerblad|kardemumma|muskot|nejlika|saffran|gurkmeja|garam masala|vaniljsocker|vaniljpulver|torkad basilika|dragon|mejram|anis|fänkålsfrö|senapsfrö|koriander(frö|, mald)|ingefära, mald|malen ingefära/
// Torrvaror och konserver som håller länge (listan finns i pantryStaples.js). Färsk pasta m.m. räknas inte.
export const isPantryStaple = (name) => !/färsk|fryst|frysta/.test(String(name || '').toLowerCase()) && guessSection(name) === 'Skafferi'
export function pantryPlace(item) {
  const name = item.name.toLowerCase()
  if (SPICE.test(name) && !/korv|chips|sås|ost\b/.test(name)) return { place: 'kryddor', days: null }
  if (/fryst|frysta|glass|fiskpinnar|pommes/.test(name)) return { place: 'frys', days: null }
  // Skafferivaror (pantryStaples.js) går före den sparade avdelningen, så att t.ex. knäckebröd inte får brödets bäst före
  if (isPantryStaple(name)) return { place: 'skafferi', days: null }
  const section = item.section && PLACES[item.section] ? item.section : guessSection(item.name)
  const p = PLACES[section]
  return p ? { place: p[0], days: p[1] } : null
}

const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
// Svarar vad som ändrades: { added: id } för en ny rad, { id, best_before } när en rad fick nytt datum (det gamla sparas)
async function toPantry(pantry, item) {
  const p = pantryPlace(item)
  if (!p) return null
  const name = item.name.trim()
  const best_before = p.days ? addDays(p.days) : null
  const same = pantry.rows.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())
  if (same) {
    if (!best_before || (same.best_before && same.best_before >= best_before)) return null
    pantry.update(same.id, { best_before })
    return { id: same.id, best_before: same.best_before || null }
  }
  const made = await pantry.insert({ name: name.charAt(0).toUpperCase() + name.slice(1), place: p.place, best_before, ...(item.qty ? { qty: item.qty } : {}) })
  return made?.[0] ? { added: made[0].id } : null
}
