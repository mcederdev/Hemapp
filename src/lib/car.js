// Bilens kostnader och hur de delas mellan två hushåll
import { futureDays } from './repeat.js'
export const CAR_KINDS = [
  { id: 'bransle', label: 'Bensin & laddning', emoji: '⛽', shared: false, quick: true },
  { id: 'forsakring', label: 'Försäkring', emoji: '🛡️', shared: true, quick: true },
  { id: 'parkering', label: 'Parkering', emoji: '🅿️', shared: true, quick: true },
  { id: 'service', label: 'Service & reparation', emoji: '🔧', shared: true, quick: true },
  { id: 'skatt', label: 'Skatt', emoji: '🏛️', shared: true },
  { id: 'besiktning', label: 'Besiktning', emoji: '✅', shared: true },
  { id: 'dack', label: 'Däck', emoji: '🛞', shared: true },
  { id: 'tvatt', label: 'Tvätt', emoji: '🧽', shared: false },
  { id: 'ovrigt', label: 'Övrigt', emoji: '📦', shared: true }
]
export const kindOf = (id) => CAR_KINDS.find((k) => k.id === id) || CAR_KINDS[CAR_KINDS.length - 1]

// Ägarens andel i procent en viss dag. share_history = [{ from: 'YYYY-MM-DD', share }] när fördelningen har ändrats,
// annars gäller owner_share alltid. Dagar före den första raden räknas med den första.
const shares = (car) => (Array.isArray(car.share_history) ? [...car.share_history].sort((a, b) => a.from.localeCompare(b.from)) : [])
export function shareOn(car, day) {
  const list = shares(car)
  if (!list.length) return Number(car.owner_share)
  return Number((list.filter((x) => x.from <= day).pop() || list[0]).share)
}
// Ny fördelning från och med en dag. Kostnader före den dagen behåller sin gamla andel.
export function changeShare(car, share, from) {
  const list = shares(car)
  const before = list.length ? list.filter((x) => x.from < from) : [{ from: '2000-01-01', share: Number(car.owner_share) }]
  return [...before, { from, share: Number(share) }]
}

// Hur mycket det andra hushållet är skyldigt ägarhushållet (negativt = ägaren är skyldig).
// paid_by_household / from_household null betyder det andra (ej kopplade) hushållet.
export function carBalance(car, costs, settlements = []) {
  const byOwner = (h) => h === car.household_id
  let owed = 0
  for (const c of costs) {
    if (!c.shared) continue
    const a = Number(c.amount), share = (c.day ? shareOn(car, c.day) : Number(car.owner_share)) / 100
    owed += byOwner(c.paid_by_household) ? a * (1 - share) : -a * share
  }
  for (const s of settlements) owed += byOwner(s.from_household) ? Number(s.amount) : -Number(s.amount)
  return Math.round(owed * 100) / 100
}

// ---- Bilens fakta och automatisk planering ----
const pad = (n) => String(n).padStart(2, '0')
const monthEnd = (y, m) => { const d = new Date(y, m, 0); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` } // m = 1–12
const addMonthsYM = (s, n) => { const [y, m] = s.split('-').map(Number); const k = y * 12 + (m - 1) + n; return [Math.floor(k / 12), (k % 12) + 1] }

// Skatteverket: sista siffran i regnumret styr betalningsmånaden. Över 3 600 kr/år delas skatten på tre månader.
const TAX_MONTH = { 0: 3, 1: 4, 2: 5, 3: 6, 4: 8, 5: 10, 6: 11, 7: 12, 8: 1, 9: 2 }
export function taxMonths(reg, perYear) {
  const digits = String(reg || '').replace(/\D/g, '')
  if (!digits) return []
  const m = TAX_MONTH[digits[digits.length - 1]]
  return Number(perYear) > 3600 ? [m, ((m + 3) % 12) + 1, ((m + 7) % 12) + 1].sort((a, b) => a - b) : [m]
}

// Transportstyrelsen: första besiktningen senast 36 månader efter att bilen togs i trafik,
// andra senast 24 månader efter den första, sedan senast 14 månader efter den förra. Räknas till månadens slut.
export function inspectionDue({ in_traffic: first, last_inspection: last }) {
  if (last) {
    const wasFirst = first && (() => { const [y, m] = addMonthsYM(first, 36); return last <= monthEnd(y, m) })()
    const [y, m] = addMonthsYM(last, wasFirst ? 24 : 14)
    return monthEnd(y, m)
  }
  if (first) { const [y, m] = addMonthsYM(first, 36); return monthEnd(y, m) }
  return null
}

// Nästa gång en viss dag i en månad infaller från och med idag
const nextYearly = (t, month, day) => { const y = Number(t.slice(0, 4)); const s = `${y}-${pad(month)}-${pad(day)}`; return s >= t ? s : `${y + 1}-${pad(month)}-${pad(day)}` }

export const INSPECT_RE = /^besiktiga/i
// Sysslor som saknas för bilen: besiktning, fordonsskatt och däckbyten. Rör inte sådant som redan finns.
export function carPlan(car, chores, t) {
  const open = chores.filter((c) => c.car_id === car.id && !c.done)
  const has = (re) => open.some((c) => re.test(c.title))
  const out = []
  const base = { car_id: car.id, shared: true }
  const due = inspectionDue(car)
  if (due && !has(INSPECT_RE) && !has(/^boka besiktning/i)) {
    const [y, m] = addMonthsYM(due, -1)
    const early = monthEnd(y, m)
    out.push({ ...base, title: `Besiktiga (senast ${new Date(due + 'T12:00').toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })})`, due_date: early < t ? t : early })
  }
  if (!has(/^fordonsskatt/i)) {
    for (const m of taxMonths(car.reg_nr, car.tax_per_year)) {
      const y = Number(t.slice(0, 4)); let d = monthEnd(y, m); if (d < t) d = monthEnd(y + 1, m)
      out.push({ ...base, title: 'Fordonsskatt', due_date: d, fixed_day: true, repeat_every: 12, repeat_unit: 'month' })
    }
  }
  if (!has(/vinterdäck/i)) out.push({ ...base, title: 'Byta till vinterdäck', due_date: nextYearly(t, 10, 15), fixed_day: true, repeat_every: 12, repeat_unit: 'month' })
  if (!has(/sommardäck/i)) out.push({ ...base, title: 'Byta till sommardäck', due_date: nextYearly(t, 4, 1), fixed_day: true, repeat_every: 12, repeat_unit: 'month' })
  return out
}

// Gamla bilpåminnelser (fliken Datum) blir sysslor under Att göra. Hoppar över sådant som redan finns.
export function remindersToChores(car, reminders, chores) {
  const open = chores.filter((c) => c.car_id === car.id && !c.done).map((c) => c.title.toLowerCase())
  const key = (t) => (/besikt/i.test(t) ? 'besikt' : /vinterdäck/i.test(t) ? 'vinterdäck' : /sommardäck/i.test(t) ? 'sommardäck' : /skatt/i.test(t) ? 'skatt' : t.toLowerCase())
  const have = new Set(open.map(key))
  return reminders.filter((r) => r.car_id === car.id && !have.has(key(r.title))).map((r) => ({
    car_id: car.id, shared: true, title: r.title, due_date: r.due_date || null,
    fixed_day: !!r.repeat_months, repeat_every: r.repeat_months || null, repeat_unit: r.repeat_months ? 'month' : null
  }))
}

// Skattebetalningar (sista dagen i betalningsmånaden) mellan from (exkl.) och to (inkl.)
export function taxPayments(car, from, to) {
  const months = taxMonths(car.reg_nr, car.tax_per_year)
  if (!months.length || !Number(car.tax_per_year)) return []
  const amount = Math.round(Number(car.tax_per_year) / months.length)
  const out = []
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const m of months) { const d = monthEnd(y, m); if (d > from && d <= to) out.push({ day: d, amount }) }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

// Kommande kostnader ett år framåt: inlagda med framtida datum, skatten och försäkringen som förra året
export function upcomingCosts(car, costs, t) {
  const [y, m] = addMonthsYM(t, 12); const end = monthEnd(y, m).slice(0, 8) + t.slice(8)
  const planned = costs.filter((c) => c.day > t).map((c) => ({ ...c, planned: true }))
  const tax = taxPayments(car, t, end).filter((p) => !costs.some((c) => c.kind === 'skatt' && c.day.slice(0, 7) === p.day.slice(0, 7)))
    .map((p) => ({ ...p, kind: 'skatt', shared: true, note: 'Fordonsskatt', auto: true }))
  const [py, pm] = addMonthsYM(t, -12); const yearAgo = `${py}-${pad(pm)}-${t.slice(8)}`
  // Återkommande kostnader (månad, kvartal, år) fortsätter framåt
  const rep = costs.filter((c) => Number(c.every_months)).flatMap((c) => futureDays(c, t, end).map((day) => ({
    day, amount: Number(c.amount), kind: c.kind, shared: c.shared, note: c.note, auto: true, repeat: true, src: c.id
  })))
  const insRepeats = costs.some((c) => c.kind === 'forsakring' && Number(c.every_months))
  const ins = costs.filter((c) => !insRepeats && c.kind === 'forsakring' && c.day > yearAgo && c.day <= t).map((c) => {
    const [ny, nm] = addMonthsYM(c.day, 12); return { day: `${ny}-${pad(nm)}-${c.day.slice(8)}`, amount: Number(c.amount), kind: 'forsakring', shared: c.shared, note: 'Som förra året', auto: true }
  }).filter((c) => !planned.some((p) => p.kind === 'forsakring' && p.day.slice(0, 7) === c.day.slice(0, 7)))
  return [...planned, ...rep, ...tax, ...ins].sort((a, b) => a.day.localeCompare(b.day))
}

// ---- Kostnaderna månad för månad, och vilka månader som är reglerade ----
// En reglering bär sina månader i anteckningen: "Reglerat · 2026-10, 2026-11".
// Gamla regleringar utan månader räknas som att de täcker allt som låg före dem.
export const monthsOf = (s) => (String(s?.note || '').match(/\d{4}-\d{2}/g) || [])
export const settleNote = (months) => `Reglerat · ${[...months].sort().join(', ')}`

export function carMonths(car, costs, settlements = [], t) {
  const by = new Map()
  const get = (ym) => { if (!by.has(ym)) by.set(ym, { ym, costs: [], settlements: [], total: 0 }); return by.get(ym) }
  for (const c of costs) if (c.day <= t) { const g = get(c.day.slice(0, 7)); g.costs.push(c); g.total += Number(c.amount) }
  const legacy = settlements.filter((s) => !monthsOf(s).length).map((s) => s.day).sort().pop() || null
  for (const s of settlements) { const ms = monthsOf(s); get(ms.length ? ms.sort().pop() : s.day.slice(0, 7)).settlements.push(s) }
  return [...by.values()].sort((a, b) => b.ym.localeCompare(a.ym)).map((g) => {
    g.costs.sort((a, b) => b.day.localeCompare(a.day) || String(b.created_at).localeCompare(String(a.created_at)))
    // Ägarhushållets perspektiv: positivt = det andra hushållet är skyldigt ägaren för just den här månaden
    g.net = carBalance(car, g.costs)
    g.by = settlements.filter((s) => monthsOf(s).includes(g.ym))
    g.settled = g.by.length > 0 || (!!legacy && g.costs.length > 0 && g.costs.every((c) => c.day <= legacy))
    // Har det tillkommit kostnader efter att månaden reglerades för sig?
    const own = g.by.filter((s) => monthsOf(s).length === 1)
    if (own.length === g.by.length && own.length) {
      const paid = carBalance(car, [], own)
      g.drift = Math.round((g.net + paid) * 100) / 100
    } else if (g.settled) {
      // Reglerad tillsammans med andra månader (eller av en äldre reglering): räkna det som lagts in efter regleringen
      const covers = g.by.length ? g.by : settlements.filter((s) => !monthsOf(s).length)
      const at = covers.map((s) => s.created_at || '').sort().pop()
      g.drift = at ? carBalance(car, g.costs.filter((c) => c.created_at && c.created_at > at)) : 0
    } else g.drift = 0
    // Kvar att reglera för månaden. En äldre reglering mitt i månaden täcker det som låg före den.
    const old = settlements.filter((s) => !monthsOf(s).length).sort((a, b) => a.day.localeCompare(b.day)).pop()
    const open = old ? g.costs.filter((c) => c.day > old.day || (c.created_at && old.created_at && c.created_at > old.created_at)) : g.costs
    g.left = g.settled ? g.drift : carBalance(car, open)
    return g
  })
}
