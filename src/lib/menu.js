// Menyn: tio sidor i en ordning. De fem första som visas hamnar i bottenmenyn, resten under Mer.
// Sparas per person på ens egen rad (members.menu = { order: [ids], hidden: [ids] }).
export const PAGES = [
  { id: 'today', label: 'Idag', icon: 'home' },
  { id: 'shopping', label: 'Handla', icon: 'cart' },
  { id: 'chores', label: 'Sysslor', icon: 'checks' },
  { id: 'calendar', label: 'Kalender', icon: 'calendar' },
  { id: 'meals', label: 'Mat', icon: 'food' },
  { id: 'child', label: 'Barnet', icon: 'star' },
  { id: 'health', label: 'Hälsa', icon: 'pill' },
  { id: 'money', label: 'Pengar & bil', icon: 'wallet' },
  { id: 'messages', label: 'Meddelanden', icon: 'chat' },
  { id: 'family', label: 'Familj & inställningar', icon: 'users' }
]
// Samlingssidor: flera delar som flikar på samma sida. Delarna har kvar sina gamla id:n, så gamla länkar,
// notiser och dolda delar (members.menu.hidden) fungerar som förut. [id, flikens namn, fullt namn]
export const HUBS = {
  calendar: [['calendar', 'Kalender'], ['pickups', 'Lämna & hämta', 'Lämna och hämta'], ['reminders', 'Årligt', 'Påminnelser & födelsedagar']],
  child: [['kids', 'Stjärnor', 'Barnens sida'], ['childinfo', 'Om barnet']],
  // Medicin och sjukdagar gäller hela familjen, inte bara barnet
  health: [['medicine', 'Medicin'], ['vab', 'VAB & sjukdagar', 'VAB & Sjukdagar']],
  money: [['finance', 'Ekonomi'], ['car', 'Bilen']],
  family: [['family', 'Familj'], ['stats', 'Statistik']]
}
const PARTS = Object.entries(HUBS).flatMap(([hub, parts]) => parts.map(([id, tab, full]) => ({ id, hub, tab, label: full || tab })))
// Vilken sida i menyn en del hör till (en vanlig sida hör till sig själv)
export const hubOf = (id) => PARTS.find((p) => p.id === id)?.hub || id
export const partLabel = (id) => PARTS.find((p) => p.id === id)?.label || PAGES.find((p) => p.id === id)?.label || id
// Kortare namn i bottenmenyn
export const SHORT = { messages: 'Chatt', money: 'Pengar', family: 'Familj' }
export const LOCKED = ['today', 'family']
export const BAR_SIZE = 5

// Undersidor som går att dölja var för sig. Döljs en undersida (eller hela sidan) försvinner också
// det som hör till den på andra ställen, t.ex. övertid i kalendern och notiser. Sparas som 'sida.under' i menu.hidden.
export const SUBS = {
  shopping: [['home', 'Slut hemma'], ['pantry', 'Skafferi', 'och bäst-före i Snart']],
  finance: [['bills', 'Räkningar'], ['subs', 'Abonnemang', 'och uppsägningar i Snart'], ['overtime', 'Övertid', 'och övertid på jobbpass i kalendern']],
  vab: [['vab', 'VAB'], ['sick', 'Sjuk själv']],
  car: [['costs', 'Kostnader'], ['todo', 'Att göra', 'och bilens sysslor på Idag']],
  stats: [['chores', 'Sysslor'], ['sick', 'Sjuk & VAB'], ['food', 'Mat'], ['pickups', 'Hämta'], ['work', 'Arbetstid']],
  reminders: [['reminders', 'Årliga saker'], ['birthdays', 'Födelsedagar', 'och födelsedagar i Snart']]
}

// Vad som syns för den inloggade. App.jsx sätter den varje gång menyn ändras.
let current = { hidden: [] }
export const setMenuState = (menu) => { current = resolveMenu(menu) }
export const isHidden = (key, hidden = current.hidden) => { const page = key.split('.')[0]; return hidden.includes(page) || hidden.includes(key) }
export const shows = (key) => !isHidden(key)
// Synliga undersidor för en sida, och vilken som ska visas om den valda är dold
export const visibleSubs = (page) => (SUBS[page] || []).map(([id]) => id).filter((id) => shows(`${page}.${id}`))
export const pickSub = (page, view, always = [], fallback) => (always.includes(view) || visibleSubs(page).includes(view) ? view : fallback || visibleSubs(page)[0] || always[0])

// Synliga delar av en samlingssida, i ordning. Är sidan själv dold syns inga.
export const visibleParts = (hub, hidden = current.hidden) => (HUBS[hub] || [[hub]]).map(([id]) => id).filter((id) => !hidden.includes(hub) && !isHidden(id, hidden))

export function resolveMenu(menu) {
  // Gamla menyval (från tiden med 18 sidor) flyttas till den sida delen hör till nu
  const o = [...new Set((menu?.order || []).map(hubOf))]
  const order = [...o.filter((id) => PAGES.some((p) => p.id === id)), ...PAGES.map((p) => p.id).filter((id) => !o.includes(id))]
  const hidden = (menu?.hidden || []).filter((id) => !LOCKED.includes(id))
  const shown = order.filter((id) => LOCKED.includes(id) || visibleParts(id, hidden).length > 0).map((id) => PAGES.find((p) => p.id === id))
  return { order, hidden, bar: shown.slice(0, BAR_SIZE), more: shown.slice(BAR_SIZE) }
}
