// Rättningarna och idéerna 107–139 (genomgången 25 december 2026)
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { monthlyTotals, obRates, obPay, obRateKnown, splitOb } from '../src/lib/overtime.js'
import { carBalance, carMonths, shareOn, changeShare } from '../src/lib/car.js'
import { withAnchor, nextHandover } from '../src/lib/custody.js'
import { expiringSoon, pantryToCheck } from '../src/lib/suggest.js'
import { parseQuick, guessKind, choreRepeat } from '../src/lib/quickadd.js'
import { checkOff, undoCheck } from '../src/lib/refill.js'

const store = {}
vi.stubGlobal('localStorage', { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v) }, removeItem: (k) => { delete store[k] } })
beforeEach(() => { for (const k of Object.keys(store)) delete store[k] })

describe('OB', () => {
  it('Fixad bugg: månader före maj 2026 räknas med de äldre beloppen', () => {
    const pass = (d) => ({ title: 'x', start: new Date(`${d}T14:00`), end: new Date(`${d}T23:00`) })
    const m = monthlyTotals([pass('2026-04-21'), pass('2026-05-19')], [], {})
    expect(m['2026-04'].ob).toBeCloseTo(3 * 23.82 + 53.2, 2)
    expect(m['2026-05'].ob).toBeCloseTo(3 * 24.54 + 54.76, 2)
    expect(obRates('2026-04-30').enkel).toBe(23.82)
    expect(obRateKnown('2025-04-30')).toBe(false)
  })
  it('Fixad bugg: 300 pass räknas fort nog för att skriva i formuläret samtidigt', () => {
    const shifts = Array.from({ length: 300 }, (_, i) => { const s = new Date(2026, 0, 1 + i, 14); return { title: 'x', start: s, end: new Date(+s + 9 * 3600000) } })
    const t0 = performance.now(); monthlyTotals(shifts, [], {}); expect(performance.now() - t0).toBeLessThan(150)
  })
  it('övertid mitt i en timme dras bort på minuten', () => {
    const at = (h) => new Date(`2026-11-10T${h}`)
    expect(splitOb(at('19:00'), at('22:30'), [[at('20:15'), at('21:05')]])).toEqual({ enkel: 130, kval: 30, storhelg: 0 })
    expect(obPay({ enkel: 60, kval: 0, storhelg: 0 }, obRates('2026-01-01'))).toBe(23.82)
  })
})

describe('Bilen', () => {
  const car = { household_id: 'A', owner_share: 50 }
  const cost = (day, amount, created_at) => ({ day, amount, shared: true, paid_by_household: 'A', created_at: created_at || `${day}T10:00:00Z` })
  it('Fixad bugg: kostnad som läggs till efter en reglering av flera månader syns som kvar', () => {
    const s = [{ day: '2026-12-01', created_at: '2026-12-01T10:00:00Z', amount: 300, from_household: 'B', note: 'Reglerat · 2026-10, 2026-11' }]
    const rows = [cost('2026-10-05', 200), cost('2026-11-05', 400), cost('2026-11-10', 400, '2026-12-05T10:00:00Z')]
    const [nov, okt] = carMonths(car, rows, s, '2026-12-25')
    expect([nov.settled, nov.left, okt.left]).toEqual([true, 200, 0])
    expect(carBalance(car, rows, s)).toBe(200)
  })
  it('Fixad bugg: samma sak efter en äldre reglering utan månad, och en månad som är halvt täckt', () => {
    const s = [{ day: '2026-11-15', created_at: '2026-11-15T10:00:00Z', amount: 100, from_household: 'B', note: 'Reglerat' }]
    const [nov] = carMonths(car, [cost('2026-11-05', 200), cost('2026-11-08', 100, '2026-12-01T10:00:00Z')], s, '2026-12-25')
    expect([nov.settled, nov.left]).toEqual([true, 50])
    const [half] = carMonths(car, [cost('2026-11-05', 200), cost('2026-11-20', 100)], s, '2026-12-25')
    expect([half.settled, half.left]).toEqual([false, 50])
  })
  it('Fixad bugg: ny fördelning ändrar inte det som redan är reglerat', () => {
    const rows = [cost('2026-11-05', 1000)], s = [{ day: '2026-12-01', created_at: '2026-12-01T10:00:00Z', amount: 500, from_household: 'B', note: 'Reglerat · 2026-11' }]
    const next = { ...car, owner_share: 70, share_history: changeShare({ ...car, share_history: [] }, 70, '2026-12-25') }
    expect(carBalance(next, rows, s)).toBe(0)
    expect(carMonths(next, rows, s, '2026-12-25')[0].left).toBe(0)
    expect(carBalance(next, [cost('2026-12-26', 1000)])).toBe(300)
    expect([shareOn(next, '2026-12-24'), shareOn(next, '2026-12-25')]).toEqual([50, 70])
    // ändras den igen från ett tidigare datum ersätts den nyare
    expect(changeShare(next, 60, '2026-12-20')).toEqual([{ from: '2000-01-01', share: 50 }, { from: '2026-12-20', share: 60 }])
  })
})

describe('Byten', () => {
  const c = { household_id: 'A', anchor: '2026-12-06', every_days: 7, handover_time: '18:00' }
  const lov = { from_date: '2026-12-20', to_date: '2027-01-03', with_anchor: true, created_at: '2026-12-01' }
  it('Fixad bugg: ett flyttat byte gäller även under ett lov, oavsett ordning', () => {
    const flytt = { from_date: '2027-01-02', from_time: '12:00', to_date: '2027-01-03', to_time: '18:00', with_anchor: false, created_at: '2026-12-10' }
    for (const exceptions of [[lov, flytt], [flytt, lov]]) {
      expect(withAnchor({ ...c, exceptions }, '2027-01-02', '13:00')).toBe(false)
      expect(nextHandover({ ...c, exceptions }, '2026-12-26').date).toBe('2027-01-02')
    }
  })
  it('flyttas samma byte två gånger gäller den senaste', () => {
    const a = { from_date: '2026-12-12', from_time: '12:00', to_date: '2026-12-13', to_time: '18:00', with_anchor: false, created_at: '2026-12-01' }
    const b = { ...a, from_time: '10:00', with_anchor: true, created_at: '2026-12-02' }
    expect(withAnchor({ ...c, exceptions: [a, b] }, '2026-12-13', '09:00')).toBe(true)
  })
})

describe('Skafferiet', () => {
  const p = [{ id: 1, name: 'Mjölk', place: 'kyl', best_before: '2026-12-26' }, { id: 2, name: 'Färs', place: 'kyl', best_before: '2026-11-20' }, { id: 3, name: 'Pasta', place: 'skafferi', best_before: null, created_at: '2026-11-01T10:00:00Z' }]
  it('Fixad bugg: varor som gick ut för veckor sedan styr inte middagsförslagen', () => {
    expect(expiringSoon(p, '2026-12-25').map((x) => x.name)).toEqual(['Mjölk'])
  })
  it('i stället frågar appen om de finns kvar, men inte om någon nyss svarat', () => {
    expect(pantryToCheck(p, '2026-12-25').map((x) => x.name)).toEqual(['Färs'])
    expect(pantryToCheck(p, '2026-12-25', { 2: '2026-12-24' })).toEqual([])
  })
  const table = (rows) => ({ rows, insert: vi.fn(async (v) => [{ ...(Array.isArray(v) ? v[0] : v), id: 'ny' }]), update: vi.fn(), remove: vi.fn() })
  it('Fixad bugg: ångrar man en bock försvinner varan ur skafferiet igen', async () => {
    const item = { id: 'i', name: 'Pasta', list_id: 'l' }, items = table([item, { id: 'r', name: 'pasta', list_id: 'komp' }]), pantry = table([])
    checkOff(items, item, [{ id: 'komp', is_refill: true }], pantry)
    await undoCheck(items, item, pantry)
    expect(pantry.remove).toHaveBeenCalledWith('ny')
    expect(items.insert.mock.calls[0][0][0]).toMatchObject({ name: 'pasta', list_id: 'komp' })
  })
  it('fanns varan redan hemma får den tillbaka sitt gamla datum', async () => {
    const item = { id: 'i', name: 'Mjölk', list_id: 'l' }, items = table([item]), pantry = table([{ id: 'm', name: 'Mjölk', best_before: '2020-01-01' }])
    await checkOff(items, item, [], pantry); await undoCheck(items, item, pantry)
    expect(pantry.remove).not.toHaveBeenCalled()
    expect(pantry.update).toHaveBeenLastCalledWith('m', { best_before: '2020-01-01' })
  })
})

describe('Snabbplus', () => {
  const g = (t, known) => guessKind(t, parseQuick(t, { today: '2026-12-25' }), known)
  it('Fixad bugg: varor och sysslor känns igen', () => {
    expect(['mjölk', 'toapapper', '2 gurkor', 'mjölk 1 l'].map((t) => g(t))).toEqual(['item', 'item', 'item', 'item'])
    expect(['städa köket imorgon', 'byt lakan', 'vattna blommorna varje vecka', 'fixa toapapper'].map((t) => g(t))).toEqual(['chore', 'chore', 'chore', 'chore'])
    expect(['tandläkare tis 15', 'kalas lör', 'ring banken kl 10'].map((t) => g(t))).toEqual(['event', 'event', 'event'])
    expect(g('Kombucha', (n) => n === 'Kombucha')).toBe('item')
  })
  it('Fixad bugg: "varje vecka" på en syssla blir en upprepning', () => {
    expect(choreRepeat(parseQuick('Vattna blommorna varje vecka', { today: '2026-12-25' }).repeat)).toEqual({ every: 1, unit: 'week' })
    expect(choreRepeat(null)).toBe(null)
  })
})

import { parseIcs, planImport } from '../src/lib/ics.js'
import { fromHere, formFromEvent } from '../src/lib/eventForm.js'
import { expandEvents } from '../src/lib/events.js'
import { importWarnings } from '../src/lib/pickup.js'
import { vabUsed, uniqueDays } from '../src/lib/vab.js'
import { reminderDue } from '../src/lib/yearly.js'
import { parseKr, nextRenewal, billOf, syncSubBill } from '../src/lib/bills.js'
import { billInMonth } from '../src/lib/repeat.js'
import { errorText } from '../src/lib/errors.js'

const ics = (...ev) => parseIcs(`BEGIN:VCALENDAR\n${ev.map((e) => `BEGIN:VEVENT\n${e}\nEND:VEVENT`).join('\n')}\nEND:VCALENDAR`)

describe('Import', () => {
  it('Fixad bugg: DURATION ger sluttid, även med larm i händelsen', () => {
    const [a, b, c] = ics('UID:1\nSUMMARY:Match\nDTSTART:20261228T180000\nDURATION:PT1H30M\nBEGIN:VALARM\nDURATION:PT5M\nEND:VALARM', 'UID:2\nSUMMARY:Lov\nDTSTART;VALUE=DATE:20261228\nDURATION:P2D', 'UID:3\nSUMMARY:X\nDTSTART:20261228T180000')
    expect(a.end).toEqual(new Date('2026-12-28T19:30'))
    expect(b.end).toEqual(new Date('2026-12-30T00:00'))
    expect(c.end).toBe(null)
  })
  const old = { id: 'e1', household_id: 'h', ics_uid: 'k_1', title: 'Pappas pass', location: 'Depån', member_id: 'm', remind_minutes: 120, category: 'jobb', starts_at: '2026-12-28T06:00:00Z', ends_at: '2026-12-28T14:00:00Z', all_day: false, rrule: null, exdates: [] }
  it('Fixad bugg: ny import ändrar bara tiderna, inte det man ändrat i appen', () => {
    const file = ics('UID:k_1\nSUMMARY:M1L494\nLOCATION:\nDTSTART:20261228T060000Z\nDTEND:20261228T150000Z', 'UID:k_2\nSUMMARY:Nytt\nDTSTART:20261229T060000Z\nDTEND:20261229T140000Z')
    const p = planImport(file, [old], { householdId: 'h', memberId: 'm', categoryOf: () => 'jobb' })
    expect([p.added.length, p.changed.length, p.renamed.length, p.removed.length]).toEqual([1, 1, 1, 0])
    expect(p.changed[0]).toMatchObject({ title: 'Pappas pass', location: 'Depån', remind_minutes: 120, member_id: 'm', ends_at: '2026-12-28T15:00:00.000Z' })
    expect(planImport(file, [old], { householdId: 'h', memberId: 'm', takeNames: true }).changed[0].title).toBe('M1L494')
  })
  it('samma fil en gång till ändrar inget, och borttagna pass listas', () => {
    const same = ics('UID:k_1\nSUMMARY:Pappas pass\nDTSTART:20261228T060000Z\nDTEND:20261228T140000Z')
    expect(planImport(same, [old], { householdId: 'h', memberId: 'm' })).toMatchObject({ rows: [], unchanged: 1, removed: [] })
    const other = ics('UID:k_9\nSUMMARY:Annat\nDTSTART:20261228T060000Z')
    expect(planImport(other, [old], { householdId: 'h', memberId: 'm' }).removed.map((e) => e.id)).toEqual(['e1'])
  })
  it('schemakoll: varnar när det nya schemat krockar med en vald hämtning, men inte för gamla krockar', () => {
    const kid = { id: 'k', name: 'Elsa', role: 'child' }, pa = { id: 'm', name: 'Erik' }, ma = { id: 'n', name: 'Anna' }
    const skola = { id: 's', household_id: 'h', member_id: 'k', title: 'Skola', category: 'skola', starts_at: '2026-12-28T07:00:00Z', ends_at: '2026-12-28T13:00:00Z' }
    const args = { existing: [skola], kids: [kid], parents: [pa, ma], pickups: [{ child_id: 'k', day: '2026-12-28', kind: 'hamta', person_id: 'm' }], vab: [], custody: [], me: { household_id: 'h' }, from: '2026-12-25', nameOf: () => 'Erik', days: 7 }
    const plan = planImport(ics('UID:k_1\nSUMMARY:Pass\nDTSTART:20261228T100000Z\nDTEND:20261228T180000Z'), [], { householdId: 'h', memberId: 'm', categoryOf: () => 'jobb' })
    expect(importWarnings({ ...args, plan }).map((w) => w.text)).toEqual(['Erik ska hämta Elsa kl 14:00 men jobbar då'])
    expect(importWarnings({ ...args, existing: [skola, { ...plan.rows[0], id: 'x' }], plan })).toEqual([])
  })
})

describe('Den här och framtida', () => {
  const serie = (rrule) => ({ id: 's', title: 'Träning', starts_at: new Date('2026-12-01T18:00').toISOString(), ends_at: new Date('2026-12-01T19:00').toISOString(), rrule, exdates: [new Date('2026-12-22T18:00').toISOString()] })
  const days = (e) => expandEvents(e, new Date('2026-11-01'), new Date('2027-02-01')).map((o) => `${o.start.getDate()}/${o.start.getMonth() + 1} ${o.start.getHours()}`)
  it('den gamla serien slutar dagen innan och den nya tar över med ny tid', () => {
    const s = serie('FREQ=WEEKLY;COUNT=6')
    const o = expandEvents([s], new Date('2026-12-15'), new Date('2026-12-16'))[0]
    const { old, fresh } = fromHere(o, { ...formFromEvent(o), time: '20:00', endTime: '21:00' })
    expect(days([{ ...s, ...old }])).toEqual(['1/12 18', '8/12 18'])
    expect(days([{ id: 'n', ...fresh }])).toEqual(['15/12 20', '29/12 20', '5/1 20']) // 22/12 är borttagen, sex gånger totalt
  })
})

describe('VAB och påminnelser', () => {
  const r = (day, v = {}) => ({ kind: 'vab', child_id: 'k', day, parent_id: 'm', full_day: true, ...v })
  it('Fixad bugg: en delad dag räknas som en dag', () => {
    const rows = [r('2026-12-01', { full_day: false, hours: 4 }), r('2026-12-01', { parent_id: 'n', full_day: false, hours: 4 }), r('2026-12-02'), r('2026-12-03', { full_day: false, hours: 2 }), r('2026-12-04', { parent_id: null }), r('2025-12-04')]
    expect(vabUsed(rows, 'k', '2026')).toBe(2.25)
    expect(uniqueDays(rows.filter((x) => x.parent_id && x.day > '2026')).length).toBe(3)
  })
  it('Fixad bugg: påminnelsen kommer både i förväg och på själva dagen', () => {
    const p = { due_date: '2026-12-31', remind_days: 7, notified_by: {} }
    const first = reminderDue(p, 'h', '2026-12-25')
    expect(first).toEqual({ h: '2026-12-31' })
    expect(reminderDue({ ...p, notified_by: first }, 'h', '2026-12-28')).toBe(null)
    const day = reminderDue({ ...p, notified_by: first }, 'h', '2026-12-31')
    expect(day).toEqual({ h: '2026-12-31', 'h:dag': '2026-12-31' })
    expect(reminderDue({ ...p, notified_by: day }, 'h', '2026-12-31')).toBe(null)
    expect(reminderDue({ ...p, notified_by: day }, 'h', '2027-01-01')).toBe(null)
    expect(reminderDue(p, 'h', '2026-12-01')).toBe(null)
  })
})

describe('Räkningar och abonnemang', () => {
  it('Fixad bugg: belopp med komma och mellanslag', () => expect(['1 234,50', '99', '', 'abc', '249 kr'].map(parseKr)).toEqual([1234.5, 99, null, null, 249]))
  it('Fixad bugg: förnyelsedatumet rullar framåt', () => {
    expect(nextRenewal({ renews_on: '2025-01-31', every_months: 1 }, '2026-02-10')).toBe('2026-02-28')
    expect(nextRenewal({ renews_on: '2025-03-01', every_months: 12 }, '2026-12-25')).toBe('2027-03-01')
  })
  const db = (rows) => ({ rows, insert: async (v) => { const x = { id: `b${rows.length}`, ...v }; rows.push(x); return [x] }, update: async (id, v) => { Object.assign(rows.find((b) => b.id === id), v); return true }, remove: async (id) => { rows.splice(rows.findIndex((b) => b.id === id), 1); return true } })
  it('ett abonnemang blir en räkning, och ändrat pris rör inte äldre månader', async () => {
    const rows = [], bills = db(rows), sub = { name: 'Film', amount: 100, paid_by: 'm', every_months: 1 }
    const id = await syncSubBill(bills, sub, true, '2026-11-10')
    const id2 = await syncSubBill(bills, { ...sub, amount: 150, bill_id: id }, true, '2026-12-10')
    const sum = (m) => rows.filter((b) => billInMonth(b, m)).reduce((a, b) => a + b.amount, 0)
    expect([sum('2026-10-01'), sum('2026-11-01'), sum('2026-12-01')]).toEqual([0, 100, 150])
    expect(await syncSubBill(bills, { ...sub, amount: 150, bill_id: id2 }, true, '2027-01-10')).toBe(id2)
    await syncSubBill(bills, { ...sub, bill_id: id2 }, false, '2027-01-10')
    expect([sum('2026-12-01'), sum('2027-01-01')]).toEqual([150, 0])
  })
  it('ett årsabonnemang ligger i månaden det förnyas, även om dagen redan varit', () => {
    expect(billOf({ name: 'x', amount: 1, every_months: 12, renews_on: '2025-12-05' }, '2026-12-20').month).toBe('2026-12-01')
    expect(billOf({ name: 'x', amount: 1, every_months: 12 }, '2026-12-20', { kind: 'fixed', every_months: 12, month: '2026-03-01' }).month).toBe('2027-03-01')
  })
  it('Fixad bugg: felmeddelanden på svenska', () => {
    expect(errorText({ message: 'TypeError: Failed to fetch' })).toMatch(/nå servern/)
    expect(errorText({ code: 'P0001', message: 'Koden finns inte' })).toBe('Koden finns inte')
    expect(errorText({ message: 'whatever' })).toMatch(/^Det gick inte att spara/)
  })
})
