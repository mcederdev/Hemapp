import test from 'node:test'
import assert from 'node:assert/strict'
import { splitBills } from './finance.js'
import { parseIcs } from './ics.js'

test('den som tjänar mer betalar mer och swishar den som betalat allt', () => {
  const people = [{ id: 'a', name: 'Anna', income: 30000 }, { id: 'b', name: 'Bo', income: 45000 }]
  const bills = [{ amount: 10000, paidBy: 'a' }, { amount: 5000, paidBy: 'a' }]
  const r = splitBills(people, bills)
  assert.equal(r.totalBills, 15000)
  assert.equal(Math.round(r.rows[0].shouldPay), 6000)
  assert.equal(Math.round(r.rows[1].shouldPay), 9000)
  assert.deepEqual(r.transfers, [{ from: 'Bo', to: 'Anna', amount: 9000 }])
})

test('jämnt fördelat om ingen inkomst är ifylld', () => {
  const people = [{ id: 'a', name: 'A', income: 0 }, { id: 'b', name: 'B', income: 0 }]
  const r = splitBills(people, [{ amount: 1000, paidBy: 'b' }])
  assert.deepEqual(r.transfers, [{ from: 'A', to: 'B', amount: 500 }])
})

test('läser händelser från ics', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1@x', 'SUMMARY:Fotboll\\, träning',
    'DTSTART:20261110T160000Z', 'DTEND:20261110T170000Z', 'LOCATION:Plan 2', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:2@x', 'SUMMARY:Studiedag', 'DTSTART;VALUE=DATE:20261120',
    'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n')
  const ev = parseIcs(ics)
  assert.equal(ev.length, 2)
  assert.equal(ev[0].title, 'Fotboll, träning')
  assert.equal(ev[0].start.toISOString(), '2026-11-10T16:00:00.000Z')
  assert.equal(ev[1].allDay, true)
  assert.equal(ev[1].start.getDate(), 20)
})

import { occurrences } from './rrule.js'
import { nextDue, repeatLabel, startOfWeek } from './dates.js'
import { guessSection } from './sections.js'
import { swishUrl } from './swish.js'

test('återkommande händelse varje tisdag och torsdag', () => {
  const start = new Date(2026, 10, 3, 17, 0) // tis 3 nov
  const occ = occurrences(start, 'FREQ=WEEKLY;BYDAY=TU,TH', new Date(2026, 10, 1), new Date(2026, 10, 15))
  assert.deepEqual(occ.map((d) => d.getDate()), [3, 5, 10, 12])
  assert.equal(occ[0].getHours(), 17)
})

test('återkommande med COUNT och INTERVAL', () => {
  const start = new Date(2026, 0, 1, 9)
  const occ = occurrences(start, 'FREQ=WEEKLY;INTERVAL=2;COUNT=3', new Date(2025, 0, 1), new Date(2027, 0, 1))
  assert.deepEqual(occ.map((d) => d.getDate()), [1, 15, 29])
})

test('återkommande med UNTIL', () => {
  const occ = occurrences(new Date(2026, 10, 1, 8), 'FREQ=DAILY;UNTIL=20261103T235959Z', new Date(2026, 9, 1), new Date(2026, 11, 1))
  assert.equal(occ.length, 3)
})

test('icke återkommande händelse', () => {
  assert.equal(occurrences(new Date(2026, 10, 5), null, new Date(2026, 10, 1), new Date(2026, 10, 30)).length, 1)
  assert.equal(occurrences(new Date(2026, 10, 5), null, new Date(2026, 11, 1), new Date(2026, 11, 30)).length, 0)
})

test('nästa datum för återkommande syssla', () => {
  assert.equal(nextDue('2026-11-07', 1, 'week'), '2026-11-14')
  assert.equal(nextDue('2026-11-07', 2, 'day'), '2026-11-09')
  assert.equal(nextDue('2026-01-31', 1, 'month'), '2026-02-28')
  assert.equal(repeatLabel(2, 'week'), 'varannan vecka')
  assert.equal(startOfWeek('2026-11-05'), '2026-11-02')
})

test('gissar avdelning', () => {
  assert.equal(guessSection('Mellanmjölk'), 'Mejeri')
  assert.equal(guessSection('Bananer'), 'Frukt & grönt')
  assert.equal(guessSection('Nötfärs'), 'Kött & fisk')
  assert.equal(guessSection('Något konstigt'), 'Övrigt')
  assert.equal(guessSection('Våtservetter'), 'Hushåll')
  assert.equal(guessSection('Ris'), 'Skafferi')
})

test('swish-länk', () => {
  const url = swishUrl('+46 70-123 45 67', 1234.4, 'Räkningar november')
  const data = JSON.parse(decodeURIComponent(url.split('data=')[1]))
  assert.equal(data.payee.value, '0701234567')
  assert.equal(data.amount.value, 1234)
})

import { expandEvents, onDay, timeLabel, dayList, shortLine } from './events.js'

test('händelse över midnatt visar bara sluttid dagen efter', () => {
  const e = { id: 'x', title: 'M1L494', starts_at: new Date(2026, 10, 4, 19, 23).toISOString(), ends_at: new Date(2026, 10, 5, 11, 5).toISOString(), all_day: false }
  const day = new Date(2026, 10, 5)
  const next = new Date(2026, 10, 6)
  const occ = expandEvents([e], day, next).filter((o) => onDay(o, day))
  assert.equal(occ.length, 1)
  assert.equal(timeLabel(occ[0], day).time, '→ 11:05')
  assert.equal(timeLabel(occ[0], day).note, 'Dag2')
  const dag2 = { id: 'y', title: 'Dag2', starts_at: new Date(2026, 10, 5).toISOString(), ends_at: new Date(2026, 10, 6).toISOString(), all_day: true }
  const list = dayList(expandEvents([e, dag2], day, next), day)
  assert.deepEqual(list.map((o) => o.title), ['M1L494'])
  assert.equal(shortLine({ start: new Date(2026, 10, 6, 13), end: new Date(2026, 10, 6, 20), title: 'Jobb', all_day: false }), '13:00–20:00 Jobb')
  const yday = new Date(2026, 10, 4)
  assert.equal(timeLabel(occ[0], yday).time, '19:23 →')
  const normal = { start: new Date(2026, 10, 5, 15), end: new Date(2026, 10, 5, 16, 30), all_day: false }
  assert.equal(timeLabel(normal, day).time, '15:00–16:30')
})

import { workTime, hoursBetween, sickDayNumber } from './vab.js'
test('vab: arbetstid från pass i kalendern', () => {
  const ev = [{ id: 'a', member_id: 'p', all_day: false, starts_at: new Date('2026-11-10T07:00').toISOString(), ends_at: new Date('2026-11-10T16:00').toISOString() },
    { id: 'b', member_id: 'x', all_day: false, starts_at: new Date('2026-11-10T05:00').toISOString(), ends_at: new Date('2026-11-10T20:00').toISOString() }]
  const w = workTime(ev, 'p', '2026-11-10')
  assert.equal(w.start, '07:00'); assert.equal(w.end, '16:00')
  assert.equal(workTime(ev, 'p', '2026-11-11'), null)
  assert.equal(hoursBetween('07:00', '16:00'), 9)
  assert.equal(hoursBetween('12:00', '16:30'), 4.5)
})
test('vab: dag i sjukperiod räknar med helg', () => {
  const rows = ['2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10'].map((day) => ({ child_id: 'c', day }))
  assert.equal(sickDayNumber(rows, 'c', '2026-11-05'), 1)
  assert.equal(sickDayNumber(rows, 'c', '2026-11-10'), 6)
})
test('vab: nattpass räknas till dagen det börjar', () => {
  const ev = [{ id: 'n', member_id: 'p', all_day: false, starts_at: new Date('2026-11-10T20:00').toISOString(), ends_at: new Date('2026-11-11T07:00').toISOString() }]
  assert.deepEqual([workTime(ev, 'p', '2026-11-10').start, workTime(ev, 'p', '2026-11-10').end], ['20:00', '07:00'])
  assert.equal(workTime(ev, 'p', '2026-11-11'), null)
  assert.equal(hoursBetween('20:00', '07:00'), 11)
})
import { planDue } from './plans.js'
test('återkommande sysslor', () => {
  // 2026-11-05 är en torsdag
  assert.equal(planDue({ unit: 'week', every: 1 }, '2026-11-05'), '2026-11-08')
  assert.equal(planDue({ unit: 'week', every: 1, last_added: '2026-11-05' }, '2026-11-08'), null)
  assert.equal(planDue({ unit: 'week', every: 1, last_added: '2026-11-05' }, '2026-11-09'), '2026-11-15')
  assert.equal(planDue({ unit: 'week', every: 2, last_added: '2026-11-05' }, '2026-11-09'), null)
  assert.equal(planDue({ unit: 'week', every: 2, last_added: '2026-11-05' }, '2026-11-16'), '2026-11-22')
  assert.equal(planDue({ unit: 'month', every: 1, last_added: '2026-11-05' }, '2026-11-30'), null)
  assert.equal(planDue({ unit: 'month', every: 1, last_added: '2026-11-05' }, '2026-12-01'), '2026-12-31')
  assert.equal(planDue({ unit: 'day', every: 2, last_added: '2026-11-05' }, '2026-11-06'), null)
  assert.equal(planDue({ unit: 'day', every: 2, last_added: '2026-11-05' }, '2026-11-07'), '2026-11-07')
})
import { guessCategory, rulePrefix } from './categories.js'
test('kategorier', () => {
  const rules = [{ prefix: 'M1L', category: 'jobb' }]
  assert.equal(guessCategory('M1L494', rules), 'jobb')
  assert.equal(guessCategory('Skola', rules), 'skola')
  assert.equal(guessCategory('Tandläkare', rules), 'vard')
  assert.equal(guessCategory('Fika', rules), null)
  assert.equal(rulePrefix('M1L494'), 'M1L')
  assert.equal(rulePrefix('M1LR09'), 'M1LR')
  assert.equal(rulePrefix('Skola'), null)
})
import { nextBirthday, advance } from './yearly.js'
test('födelsedagar och påminnelser', () => {
  assert.deepEqual(nextBirthday('2018-11-20', '2026-11-05'), { date: '2026-11-20', daysLeft: 15, age: 8 })
  assert.deepEqual(nextBirthday('2018-03-01', '2026-11-05'), { date: '2027-03-01', daysLeft: 116, age: 9 })
  assert.equal(nextBirthday('2016-02-29', '2027-01-01').date, '2027-02-28')
  assert.equal(advance('2026-01-31', 1), '2026-02-28')
  assert.equal(advance('2026-04-01', 12), '2027-04-01')
})

import { withAnchor, isHandover, nextHandover, withUs } from './custody.js'
test('växelvis boende: söndagar kl 18 varannan vecka', () => {
  const c = { household_id: 'A', anchor: '2026-11-01', every_days: 7, handover_time: '18:00:00' } // sön 1 nov kommer barnet till A
  assert.equal(withAnchor(c, '2026-11-01', '17:00'), false)
  assert.equal(withAnchor(c, '2026-11-01', '18:30'), true)
  assert.equal(withAnchor(c, '2026-11-05'), true)
  assert.equal(withAnchor(c, '2026-11-08', '17:59'), true)
  assert.equal(withAnchor(c, '2026-11-09'), false)
  assert.equal(withAnchor(c, '2026-10-28'), false)
  assert.equal(isHandover(c, '2026-11-15'), true)
  assert.equal(isHandover(c, '2026-11-14'), false)
  assert.deepEqual(nextHandover(c, '2026-11-05', '10:00'), { date: '2026-11-08', time: '18:00', toAnchor: false })
  assert.deepEqual(nextHandover(c, '2026-11-08', '10:00'), { date: '2026-11-08', time: '18:00', toAnchor: false })
  assert.deepEqual(nextHandover(c, '2026-11-08', '19:00'), { date: '2026-11-15', time: '18:00', toAnchor: true })
  assert.equal(withUs(c, 'B', '2026-11-10'), true)
})

test('växelvis boende: flytta bytet en gång', async () => {
  const { moveHandover } = await import('./custody.js')
  const base = { household_id: 'A', anchor: '2026-11-01', every_days: 7, handover_time: '18:00' }
  // Tidigare: lördag kl 12 i stället för söndag kl 18
  const e = moveHandover(base, { date: '2026-11-08', time: '18:00' }, { date: '2026-11-07', time: '12:00' })
  assert.deepEqual(e, { from_date: '2026-11-07', from_time: '12:00', to_date: '2026-11-08', to_time: '18:00', with_anchor: false })
  const c = { ...base, exceptions: [e] }
  assert.equal(withAnchor(c, '2026-11-07', '11:59'), true)
  assert.equal(withAnchor(c, '2026-11-07', '12:00'), false)
  assert.equal(isHandover(c, '2026-11-07'), true)
  assert.equal(isHandover(c, '2026-11-08'), false)
  assert.deepEqual(nextHandover(c, '2026-11-07', '08:00'), { date: '2026-11-07', time: '12:00', toAnchor: false })
  assert.deepEqual(nextHandover(c, '2026-11-07', '13:00'), { date: '2026-11-15', time: '18:00', toAnchor: true })
  // Senare: måndag kl 10
  const l = { ...base, exceptions: [moveHandover(base, { date: '2026-11-08', time: '18:00' }, { date: '2026-11-09', time: '10:00' })] }
  assert.equal(isHandover(l, '2026-11-08'), false)
  assert.deepEqual(nextHandover(l, '2026-11-08', '10:00'), { date: '2026-11-09', time: '10:00', toAnchor: false })
  // Samma dag, tidigare klockslag
  const s = { ...base, exceptions: [moveHandover(base, { date: '2026-11-08', time: '18:00' }, { date: '2026-11-08', time: '12:00' })] }
  assert.deepEqual(nextHandover(s, '2026-11-08', '09:00'), { date: '2026-11-08', time: '12:00', toAnchor: false })
})

import { carBalance } from './car.js'
test('bil: delade kostnader och reglering', () => {
  const car = { household_id: 'A', owner_share: 50 }
  const costs = [
    { amount: 6000, shared: true, paid_by_household: 'A' }, // försäkring: B ska betala 3000
    { amount: 800, shared: false, paid_by_household: 'A' }, // bensin delas inte
    { amount: 400, shared: true, paid_by_household: 'B' } // parkering: A ska betala 200
  ]
  assert.equal(carBalance(car, costs), 2800)
  assert.equal(carBalance(car, costs, [{ amount: 2800, from_household: 'B' }]), 0)
  assert.equal(carBalance({ ...car, owner_share: 70 }, [{ amount: 1000, shared: true, paid_by_household: null }]), -700)
})

test('växelvis boende: lov ändrar schemat', () => {
  // Jullov: barnet är hos A från sön 20 dec 18:00 till sön 3 jan 18:00 trots att 27 dec vore B:s vecka
  const c = { household_id: 'A', anchor: '2026-11-01', every_days: 7, handover_time: '18:00', exceptions: [{ from_date: '2026-12-20', to_date: '2027-01-03', with_anchor: true }] }
  assert.equal(withAnchor(c, '2026-12-29'), true)
  assert.equal(isHandover(c, '2026-12-27'), false)
  assert.equal(nextHandover(c, '2026-12-21').date, '2027-01-03')
  assert.equal(withAnchor(c, '2027-01-04'), false)
})

import { medicineStatus } from './medicine.js'
test('medicin: räcker till', () => {
  const m = { bottle_size: 100, full_size: 100, dose: 5, doses_per_day: 2, opened_on: '2026-11-01' }
  assert.deepEqual(medicineStatus(m, '2026-11-05'), { left: 60, daysLeft: 6, runsOut: '2026-11-11', share: 0.6 })
  assert.equal(medicineStatus(m, '2026-12-01').left, 0)
})

import { suggestWeek, expiringSoon } from './suggest.js'
test('veckoförslag undviker det som ätits nyligen och använder det som går ut', () => {
  const all = [{ name: 'Tacos', category: 'kott' }, { name: 'Lax', category: 'fisk' }, { name: 'Pannkakor', category: 'veg' }, { name: 'Lasagne', category: 'kott' }]
  const plan = [{ day: '2026-11-01', dish: 'Tacos' }]
  const pantry = [{ name: 'Mjölk', best_before: '2026-11-06' }, { name: 'Ris', best_before: '2027-05-01' }]
  const dishItems = [{ dish: 'Pannkakor', items: ['mjölk', 'ägg', 'mjöl'] }]
  assert.deepEqual(expiringSoon(pantry, '2026-11-05').map((x) => x.name), ['Mjölk'])
  const r = suggestWeek({ all, plan, days: ['2026-11-05', '2026-11-06', '2026-11-07'], today: '2026-11-05', pantry, dishItems, random: () => 0 })
  assert.equal(r[0].dish, 'Pannkakor')
  assert.deepEqual(r[0].uses, ['Mjölk'])
  assert.ok(!r.some((x) => x.dish === 'Tacos'))
  assert.equal(new Set(r.map((x) => x.dish)).size, r.length)
})

import { pantryPlace } from './refill.js'
test('avbockade varor hamnar på rätt ställe hemma', () => {
  assert.equal(pantryPlace({ name: 'Mjölk' }).place, 'kyl')
  assert.equal(pantryPlace({ name: 'Pasta' }).place, 'skafferi')
  assert.equal(pantryPlace({ name: 'Frysta ärtor' }).place, 'frys')
  assert.equal(pantryPlace({ name: 'Bananer' }), null)
  assert.equal(pantryPlace({ name: 'Tandkräm', section: 'Hygien' }), null)
  assert.equal(pantryPlace({ name: 'Nötfärs', section: 'Kött & fisk' }).days, 2)
})

import { freeParent } from './pickup.js'
test('hämta/lämna förväljs till den som är ledig', () => {
  const at = new Date('2026-11-06T15:00')
  const job = (id, s, e) => ({ id: 'j' + id + s, member_id: id, category: 'jobb', all_day: false, starts_at: new Date(`2026-11-06T${s}`).toISOString(), ends_at: new Date(`2026-11-06T${e}`).toISOString() })
  const P = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
  assert.equal(freeParent([job('a', '08:00', '17:00')], P, at).id, 'b')
  assert.equal(freeParent([], P, at), null)
  assert.equal(freeParent([job('a', '08:00', '17:00'), job('b', '07:00', '16:00')], P, at), null)
})

import { test as t2 } from 'node:test'
t2('syssla med fast dag syns först den dagen, fri syns hela veckan', async () => {
  const { showToday } = await import('./choreRules.js')
  assert.equal(showToday({ plan_id: 'p', fixed_day: true, due_date: '2026-11-12' }, '2026-11-09'), false)
  assert.equal(showToday({ plan_id: 'p', fixed_day: true, due_date: '2026-11-12' }, '2026-11-12'), true)
  assert.equal(showToday({ plan_id: 'p', fixed_day: false, due_date: '2026-11-15' }, '2026-11-09'), true)
  assert.equal(showToday({ due_date: '2026-11-12' }, '2026-11-09'), false)
})

import { taxMonths, inspectionDue, carPlan } from './car.js'
test('fordonsskatt: slutsiffran styr månaden, över 3600 kr tre månader', () => {
  assert.deepEqual(taxMonths('ABC121', 1500), [4])
  assert.deepEqual(taxMonths('ABC12D', 1500), [5])
  assert.deepEqual(taxMonths('ABC120', 5000), [3, 7, 11])
  assert.deepEqual(taxMonths('XYZ998', 4000), [1, 5, 9])
})
test('besiktning 36-24-14 månader', () => {
  assert.equal(inspectionDue({ in_traffic: '2024-05-10' }), '2027-05-31')
  assert.equal(inspectionDue({ in_traffic: '2020-05-10', last_inspection: '2023-04-02' }), '2025-04-30')
  assert.equal(inspectionDue({ in_traffic: '2015-05-10', last_inspection: '2026-03-20' }), '2027-05-31')
  assert.equal(inspectionDue({}), null)
})
test('bilplanen lägger bara till det som saknas', () => {
  const car = { id: 'c', reg_nr: 'ABC121', tax_per_year: 1000, in_traffic: '2015-01-01', last_inspection: '2026-03-01' }
  const p = carPlan(car, [{ car_id: 'c', done: false, title: 'Byta till vinterdäck' }], '2026-11-06')
  assert.deepEqual(p.map((x) => x.title.split(' ')[0]), ['Besiktiga', 'Fordonsskatt', 'Byta'])
  assert.equal(p[1].due_date, '2027-04-30')
  assert.equal(p[0].due_date, '2027-04-30')
})
import { remindersToChores } from './car.js'
test('bilpåminnelser blir sysslor utan dubbletter', () => {
  const car = { id: 'c' }
  const out = remindersToChores(car, [{ car_id: 'c', title: 'Bilbesiktning', due_date: '2027-01-30', repeat_months: 12 }, { car_id: 'c', title: 'Bilförsäkringen förnyas', due_date: '2027-03-01', repeat_months: 12 }],
    [{ car_id: 'c', done: false, title: 'Besiktiga (senast 31 jan. 2027)' }])
  assert.deepEqual(out.map((x) => x.title), ['Bilförsäkringen förnyas'])
  assert.equal(out[0].repeat_unit, 'month')
})
import { taxPayments, upcomingCosts } from './car.js'
test('skatten blir kostnader och syns bland kommande', () => {
  const car = { reg_nr: 'FTJ48A', tax_per_year: 360 }
  assert.deepEqual(taxPayments(car, '2026-11-06', '2027-11-06'), [{ day: '2027-01-31', amount: 360 }])
  const up = upcomingCosts(car, [{ kind: 'forsakring', day: '2026-02-10', amount: 4000, shared: true }, { kind: 'service', day: '2026-12-01', amount: 2500 }], '2026-11-06')
  assert.deepEqual(up.map((c) => `${c.kind} ${c.day}`), ['service 2026-12-01', 'skatt 2027-01-31', 'forsakring 2027-02-10'])
})
import { splitOvertime, overtimePay, isRed, reportDay } from './overtime.js'
test('övertid enligt kollektivavtalet', () => {
  const s = { salary: 43670 }
  // tisdag 10 nov 2026 16:00–21:30: 4 h vardag + 1,5 h annan tid
  const a = splitOvertime(new Date('2026-11-10T16:00'), new Date('2026-11-10T21:30'))
  assert.deepEqual(a, { day: 240, other: 90, total: 330 })
  assert.equal(Math.round(overtimePay(a, s)), Math.round(4 * 43670 / 94 + 1.5 * 43670 / 72))
  assert.equal(splitOvertime(new Date('2026-11-10T16:00'), new Date('2026-11-10T16:10')).total, 0)
  // lördag = annan tid, julafton = annan tid, arbetsfri vardag = annan tid
  assert.equal(splitOvertime(new Date('2026-11-14T10:00'), new Date('2026-11-14T11:00')).other, 60)
  assert.equal(splitOvertime(new Date('2026-12-24T10:00'), new Date('2026-12-24T11:00')).other, 60)
  assert.equal(splitOvertime(new Date('2026-11-10T10:00'), new Date('2026-11-10T11:00'), { freeDay: true }).other, 60)
  assert.ok(isRed('2026-04-03') && isRed('2026-06-19') && isRed('2026-05-14') && !isRed('2026-11-10'))
  assert.equal(reportDay('2026-11-06'), '2026-11-29')
  assert.equal(reportDay('2027-02-10'), '2027-02-27')
})
test('övertid under 15 min med undantag', () => {
  assert.equal(splitOvertime(new Date('2026-11-10T16:00'), new Date('2026-11-10T16:10'), { minMinutes: 0 }).total, 10)
})

test('dolda undersidor', async () => {
  const { setMenuState, shows, pickSub, isHidden } = await import('./menu.js')
  setMenuState({ hidden: ['finance.overtime', 'car'] })
  assert.equal(shows('finance'), true)
  assert.equal(shows('finance.overtime'), false)
  assert.equal(shows('car.todo'), false)
  assert.equal(pickSub('finance', 'overtime'), 'bills')
  assert.equal(pickSub('shopping', 'list', ['list'], 'list'), 'list')
  assert.equal(isHidden('stats.food', []), false)
  setMenuState(null)
})

test('färre sidor i menyn (140)', async () => {
  const { resolveMenu, hubOf, visibleParts, PAGES } = await import('./menu.js')
  assert.equal(PAGES.length, 10)
  const def = resolveMenu(null)
  assert.deepEqual(def.bar.map((p) => p.id), ['today', 'shopping', 'chores', 'calendar', 'meals'])
  assert.deepEqual(def.more.map((p) => p.id), ['child', 'health', 'money', 'messages', 'family'])
  // Gamla delar hamnar på sin samlingssida
  assert.equal(hubOf('car'), 'money')
  assert.equal(hubOf('vab'), 'health')
  assert.equal(hubOf('medicine'), 'health')
  assert.equal(hubOf('pickups'), 'calendar')
  assert.equal(hubOf('stats'), 'family')
  assert.equal(hubOf('shopping'), 'shopping')
  // En gammal egen ordning flyttas över: Ekonomi i bottenmenyn blir Pengar & bil
  const old = resolveMenu({ order: ['today', 'finance', 'shopping', 'medicine', 'calendar', 'car', 'kitchen', 'review'], hidden: [] })
  assert.deepEqual(old.bar.map((p) => p.id), ['today', 'money', 'shopping', 'health', 'calendar'])
  // Dolda delar syns inte som flikar, och en sida där allt är dolt försvinner ur menyn
  assert.deepEqual(visibleParts('money', ['car']), ['finance'])
  assert.deepEqual(visibleParts('calendar', ['calendar']), [])
  const allHidden = resolveMenu({ hidden: ['finance', 'car'] })
  assert.ok(!allHidden.more.some((p) => p.id === 'money'))
  assert.ok(resolveMenu({ hidden: ['family'] }).more.some((p) => p.id === 'family'))
})

test('snabb inmatning', async () => {
  const { parseQuick, guessKind } = await import('./quickadd.js')
  const members = [{ id: 'j', name: 'Juhani' }, { id: 'm', name: 'Mamma' }]
  const t = '2026-11-07' // lördag
  let r = parseQuick('Tandläkare Juhani tis 15-16', { today: t, members })
  assert.deepEqual([r.title, r.date, r.time, r.endTime, r.member], ['Tandläkare', '2026-11-10', '15:00', '16:00', 'j'])
  assert.equal(guessKind('x', r), 'event')
  r = parseQuick('fotboll imorgon kl 10 varje vecka', { today: t, members })
  assert.deepEqual([r.title, r.date, r.time, r.repeat], ['Fotboll', '2026-11-08', '10:00', 'weekly'])
  r = parseQuick('Mammas födelsedag 12 dec', { today: t, members })
  assert.deepEqual([r.title, r.date, r.member], ['Födelsedag', '2026-12-12', 'm'])
  r = parseQuick('mjölk, ägg och bröd', { today: t, members })
  assert.deepEqual(r.items, ['Mjölk', 'Ägg', 'Bröd'])
  assert.equal(guessKind('mjölk, ägg och bröd', r), 'item')
  r = parseQuick('Dammsuga bilen', { today: t, members })
  assert.equal(guessKind('Dammsuga bilen', r), 'chore')
  r = parseQuick('Möte lör 9.30', { today: t, members })
  assert.deepEqual([r.date, r.time], ['2026-11-07', '09:30'])
  r = parseQuick('Simning nästa lör', { today: t, members })
  assert.equal(r.date, '2026-11-14')
})
import { billInMonth, dueDays, subMonths } from './repeat.js'
test('återkommande kostnader: månad, kvartal och år', () => {
  assert.equal(billInMonth({ kind: 'fixed' }, '2026-05-01'), true)
  const q = { kind: 'fixed', every_months: 3, month: '2026-01-01' }
  assert.deepEqual(['2025-10-01', '2026-01-01', '2026-02-01', '2026-04-01', '2027-01-01'].map((m) => billInMonth(q, m)), [false, true, false, true, true])
  assert.equal(billInMonth({ kind: 'fixed', every_months: 12, month: '2026-03-01' }, '2027-03-01'), true)
  assert.equal(billInMonth({ kind: 'once', month: '2026-03-01' }, '2026-04-01'), false)
  assert.deepEqual(dueDays({ day: '2026-08-15', every_months: 1 }, '2026-11-09'), ['2026-09-15', '2026-10-15'])
  assert.deepEqual(dueDays({ day: '2026-08-15', every_months: 3 }, '2026-11-09'), [])
  assert.deepEqual(dueDays({ day: '2026-08-15' }, '2027-11-09'), [])
  assert.equal(subMonths({ period: 'year' }), 12)
  assert.equal(subMonths({ period: 'month', every_months: 3 }), 3)
  const up = upcomingCosts({}, [{ id: 'x', kind: 'parkering', day: '2026-11-01', amount: 500, shared: true, every_months: 3 }], '2026-11-09')
  assert.deepEqual(up.map((c) => c.day), ['2027-02-01', '2027-05-01', '2027-08-01', '2027-11-01'])
})

import { parseIngredient, addQty, scaleQty, combineLines, isBasic, splitTyped, linesOf } from './qty.js'

test('läser receptrader med mängd och enhet', () => {
  assert.deepEqual(parseIngredient('ca 2 dl vispgrädde'), { name: 'Vispgrädde', qty: '2 dl' })
  assert.deepEqual(parseIngredient('1 gul lök, finhackad'), { name: 'Gul lök', qty: '1 st' })
  assert.deepEqual(parseIngredient('1 burk krossade tomater (400 g)'), { name: 'Krossade tomater', qty: '1 burk' })
  assert.deepEqual(parseIngredient('½ gurka'), { name: 'Gurka', qty: '½ st' })
  assert.deepEqual(parseIngredient('2-3 klyftor vitlök'), { name: 'Vitlök', qty: '3 klyftor' })
  assert.deepEqual(parseIngredient('500 g kycklingfilé'), { name: 'Kycklingfilé', qty: '500 g' })
  assert.deepEqual(parseIngredient('1 stor gul lök'), { name: 'Gul lök', qty: '1 st' })
  assert.deepEqual(parseIngredient('salt och peppar'), { name: 'Salt och peppar', qty: '' })
  assert.deepEqual(parseIngredient('8 tortillabröd'), { name: 'Tortillabröd', qty: '8 st' })
  assert.deepEqual(parseIngredient('1 1/2 dl gräddfil'), { name: 'Gräddfil', qty: '1,5 dl' })
  assert.deepEqual(parseIngredient('500 g \u200bköttfärs'), { name: 'Köttfärs', qty: '500 g' })
  assert.deepEqual(parseIngredient('\u200b500\u00a0g köttfärs'), { name: 'Köttfärs', qty: '500 g' })
})

test('mängder räknas ihop', () => {
  assert.equal(addQty('1 st', '1 st'), '2 st')
  assert.equal(addQty('500 g', '1 kg'), '1,5 kg')
  assert.equal(addQty('2 dl', '3 dl', '1 l'), '1,5 l')
  assert.equal(addQty('1 burk', '200 g'), '1 burk + 200 g')
  assert.equal(addQty('1 burk', '1 burk'), '2 burkar')
  assert.equal(addQty('2 burkar', '½ st'), '2 burkar + ½ st')
  assert.equal(addQty('', '2 st'), '2 st')
  assert.equal(addQty('', ''), '')
})

test('två rätter med gurka blir två gurkor', () => {
  const r = combineLines([
    { dish: 'Tacos', lines: [{ name: 'Gurka', qty: '1 st' }, { name: 'Nötfärs', qty: '500 g' }] },
    { dish: 'Sallad', lines: [{ name: 'gurka', qty: '1 st' }] }
  ])
  assert.deepEqual(r.find((x) => x.name === 'Gurka'), { name: 'Gurka', qty: '2 st', dishes: ['Tacos', 'Sallad'] })
})

test('portioner räknar om mängden', () => {
  assert.equal(scaleQty('1 st', 1.5), '1½ st')
  assert.equal(scaleQty('1 st', 1.3), '1½ st')
  assert.equal(scaleQty('500 g', 1.5), '750 g')
  assert.equal(scaleQty('2 dl', 0.5), '1 dl')
})

test('basvaror och snabbinmatning', () => {
  assert.equal(isBasic('Salt'), true)
  assert.equal(isBasic('Olivolja'), true)
  assert.equal(isBasic('Smör till stekning'), true)
  assert.equal(isBasic('Gurka'), false)
  assert.deepEqual(splitTyped('2 gurkor'), { name: 'Gurkor', qty: '2 st' })
  assert.deepEqual(splitTyped('mjölk 1 l'), { name: 'Mjölk', qty: '1 l' })
  assert.deepEqual(splitTyped('mjölk'), { name: 'Mjölk', qty: '' })
  assert.deepEqual(linesOf({ items: ['Ost'] }), [{ name: 'Ost', qty: '' }])
})

import { extractRecipe } from './recipe.js'

test('läser recept från en receptsida (JSON-LD)', () => {
  const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},
    {"@type":["Recipe"],"name":"Kycklingenchiladas","recipeYield":"4 portioner",
     "recipeIngredient":["8 tortillabröd","500 g kycklingfilé","1 gurka"],
     "recipeInstructions":[{"@type":"HowToSection","itemListElement":[{"@type":"HowToStep","text":"Sätt ugnen på 225&deg;."},{"@type":"HowToStep","text":"Stek kycklingen."}]}]}]}</script></head></html>`
  const r = extractRecipe(html)
  assert.equal(r.name, 'Kycklingenchiladas')
  assert.equal(r.servings, 4)
  assert.deepEqual(r.ingredients, ['8 tortillabröd', '500 g kycklingfilé', '1 gurka'])
  assert.equal(r.instructions.length, 2)
  assert.equal(extractRecipe('<html></html>'), null)
})

import { addToItem } from './qty.js'
test('vara utan mängd på listan räknas som 1 st', () => {
  assert.equal(addToItem('', '1 st'), '2 st')
  assert.equal(addToItem('', '500 g'), '500 g')
  assert.equal(addToItem('1 l', '5 dl'), '1,5 l')
})

import { itemKey } from './qty.js'
test('samma vara i ental och flertal', () => {
  assert.equal(itemKey('Gurka'), itemKey('gurkor'))
  assert.equal(itemKey('Tomat'), itemKey('Tomater'))
  assert.equal(itemKey('Lök'), itemKey('Lökar'))
  assert.notEqual(itemKey('Ost'), itemKey('Ris'))
})

import { unitText, packName } from './medicine.js'
test('medicinenheter: dos/doser och förpackning', () => {
  assert.equal(unitText('doser', 1), 'dos')
  assert.equal(unitText('doser', 2), 'doser')
  assert.equal(unitText('ml', 5), 'ml')
  assert.equal(packName('doser'), 'förpackning')
  assert.equal(packName('st'), 'ask')
})

import { usesItems } from './suggest.js'
import { parseQuick } from './quickadd.js'
test('förslag som använder det som snart går ut läser de föreslagna varorna', () => {
  assert.equal(usesItems('Tacos', [{ name: 'Gräddfil' }], []).length, 1)
  assert.equal(usesItems('Tacos', [{ name: 'Gräddfil' }], [{ dish: 'Tacos', lines: [{ name: 'Nötfärs', qty: '' }] }]).length, 0)
})
test('halva skedar visas som ½', () => {
  assert.equal(parseIngredient('1/2 tsk salt').qty, '½ tsk')
  assert.equal(scaleQty('1 msk', 1.5), '1½ msk')
})
test('snabbinmatning delar inte 1,5 l mjölk i två', () => {
  assert.deepEqual(parseQuick('1,5 l mjölk, 2 gurkor', { today: '2026-11-10' }).items, ['1,5 l mjölk', '2 gurkor'])
})

test('medicin: delad vårdnad räknas bara ner när barnet är hos ägaren', () => {
  const c = { household_id: 'A', child_id: 'k', anchor: '2026-11-01', every_days: 7, handover_time: '18:00', exceptions: [] }
  const times = [{ time: '08:00', amount: 5 }, { time: '20:00', amount: 5 }]
  const ours = { household_id: 'A', bottle_size: 100, full_size: 100, dose: 10, doses_per_day: 1, times, opened_on: '2026-11-01' }
  // 1/11 kväll + 2–7/11 + 8/11 morgon = 5 + 60 + 5
  assert.equal(medicineStatus(ours, '2026-11-09', c).left, 30)
  // Veckan hos andra föräldern: ingenting går åt
  assert.equal(medicineStatus(ours, '2026-11-15', c).left, 30)
  // Andra hushållets egen flaska räknas tvärtom: 1/11 morgon + 8/11 kväll
  const theirs = { ...ours, household_id: 'B' }
  assert.equal(medicineStatus(theirs, '2026-11-09', c).left, 90)
  // Från 9/11 (hos B): 30 kvar räcker 15/11 kväll + 16–17/11, slut 18/11
  assert.equal(medicineStatus(ours, '2026-11-09', c).runsOut, '2026-11-18')
  // Utan vårdnad som förut
  assert.equal(medicineStatus(ours, '2026-11-09').left, 20)
})

import { validCode, productFromOff, placeFromCategories } from './barcode.js'
test('streckkoder: kontrollsiffra och Open Food Facts', () => {
  assert.ok(validCode('7318690017622'))
  assert.ok(validCode('96385074'))
  assert.ok(!validCode('7318690017623'))
  assert.ok(!validCode('12345'))
  assert.ok(!validCode('abc'))
  const p = productFromOff({ status: 1, product: { product_name: 'MELLANMJÖLK', brands: 'Arla,Arla Foods', quantity: '1,5 l', categories_tags: ['en:dairies', 'en:milks'] } })
  assert.deepEqual(p, { name: 'Mellanmjölk', brand: 'Arla', qty: '1,5 l', place: 'kyl' })
  assert.equal(productFromOff({ status: 0 }), null)
  assert.equal(productFromOff({ status: 1, product: { product_name_sv: 'Pommes frites', categories_tags: ['en:frozen-foods'] } }).place, 'frys')
  assert.equal(placeFromCategories(['en:pastas']), 'skafferi')
  assert.equal(placeFromCategories([]), null)
})

test('kryddor får egen plats', () => {
  assert.equal(pantryPlace({ name: 'Svartpeppar' }).place, 'kryddor')
  assert.equal(pantryPlace({ name: 'Salt' }).place, 'kryddor')
  assert.equal(pantryPlace({ name: 'Tacokrydda' }).place, 'kryddor')
  assert.equal(pantryPlace({ name: 'Kanel' }).place, 'kryddor')
  assert.notEqual(pantryPlace({ name: 'Chilisås' })?.place, 'kryddor')
  assert.equal(pantryPlace({ name: 'Kryddkorv' }).place, 'kyl')
  assert.equal(pantryPlace({ name: 'Pasta' }).place, 'skafferi')
  assert.equal(placeFromCategories(['en:groceries', 'en:spices']), 'kryddor')
})

import { carMonths, settleNote, monthsOf } from './car.js'
test('bil: kostnader per månad och reglerade månader', () => {
  const car = { household_id: 'A', owner_share: 50 }
  const costs = [
    { day: '2026-11-03', amount: 1000, shared: true, paid_by_household: 'A' },
    { day: '2026-11-20', amount: 500, shared: false, paid_by_household: 'B' },
    { day: '2026-12-02', amount: 400, shared: true, paid_by_household: 'B' },
    { day: '2027-01-10', amount: 999, shared: true, paid_by_household: 'A' } // framtida: inte med
  ]
  let m = carMonths(car, costs, [], '2026-12-25')
  assert.deepEqual(m.map((g) => g.ym), ['2026-12', '2026-11'])
  assert.equal(m[1].total, 1500)
  assert.equal(m[1].net, 500)
  assert.equal(m[0].net, -200)
  assert.equal(m.some((g) => g.settled), false)
  // November regleras för sig
  const nov = { day: '2026-12-25', amount: 500, from_household: 'B', note: settleNote(['2026-11']) }
  assert.deepEqual(monthsOf(nov), ['2026-11'])
  m = carMonths(car, costs, [nov], '2026-12-25')
  assert.equal(m[1].settled, true)
  assert.equal(m[1].drift, 0)
  assert.equal(m[1].settlements.length, 1)
  assert.equal(m[0].settled, false)
  // Ny kostnad i november efter regleringen syns som rest
  m = carMonths(car, [...costs, { day: '2026-11-25', amount: 200, shared: true, paid_by_household: 'A' }], [nov], '2026-12-25')
  assert.equal(m[1].drift, 100)
  // Gammal reglering utan månader täcker allt före den
  m = carMonths(car, costs, [{ day: '2026-11-30', amount: 500, from_household: 'B', note: 'Reglerat' }], '2026-12-25')
  assert.equal(m[1].settled, true)
  assert.equal(m[0].settled, false)
})
import { obKind, splitOb, obPay } from './overtime.js'
test('OB och storhelg enligt § 10', () => {
  const k = (s) => obKind(new Date(s))
  // vanlig tisdag: enkel 19–22, kvalificerad 22–06
  assert.deepEqual([k('2026-11-10T18:59'), k('2026-11-10T19:00'), k('2026-11-10T22:00'), k('2026-11-11T05:59'), k('2026-11-11T06:00')], [null, 'enkel', 'kval', 'kval', null])
  // helg fre 19 – mån 07
  assert.deepEqual([k('2026-11-13T18:59'), k('2026-11-13T19:00'), k('2026-11-15T12:00'), k('2026-11-16T06:59'), k('2026-11-16T07:00')], [null, 'kval', 'kval', 'kval', null])
  // jul: 23 dec kl 19 – första vardagen efter (mån 28 dec) kl 07
  assert.deepEqual([k('2026-12-23T18:59'), k('2026-12-23T19:00'), k('2026-12-28T06:59'), k('2026-12-28T07:00')], [null, 'storhelg', 'storhelg', null])
  // nyår: 30 dec kl 19 – mån 4 jan 2027 kl 07
  assert.deepEqual([k('2026-12-30T19:00'), k('2027-01-01T12:00'), k('2027-01-04T06:59'), k('2027-01-04T07:00')], ['storhelg', 'storhelg', 'storhelg', null])
  // påsk 2026: skärtorsdag 2 apr kl 19 – tis 7 apr kl 07
  assert.deepEqual([k('2026-04-02T18:59'), k('2026-04-02T19:00'), k('2026-04-07T06:59'), k('2026-04-07T07:00')], [null, 'storhelg', 'storhelg', null])
  // midsommar, pingst, nationaldagen
  assert.equal(k('2026-06-18T19:00'), 'storhelg'); assert.equal(k('2026-06-22T07:00'), null)
  assert.equal(k('2026-05-22T19:00'), 'storhelg'); assert.equal(k('2026-06-06T10:00'), 'storhelg')
  // trettondagen 2027 (ons): 5 jan kl 19 – tor 7 jan kl 07 kvalificerad
  assert.deepEqual([k('2027-01-05T19:00'), k('2027-01-06T12:00'), k('2027-01-07T07:00')], ['kval', 'kval', null])
  // klämdag: mån 5 jan 2026 mellan söndag och trettondagen
  assert.equal(k('2026-01-05T10:00'), 'kval')
  const sp = splitOb(new Date('2026-11-10T14:00'), new Date('2026-11-10T23:00'))
  assert.deepEqual(sp, { enkel: 180, kval: 60, storhelg: 0 })
  assert.equal(obPay(sp).toFixed(2), (3 * 24.54 + 54.76).toFixed(2))
})
import { monthlyTotals } from './overtime.js'
test('OB och övertid per månad från schemat', () => {
  const shifts = [
    { start: new Date('2026-11-10T14:00'), end: new Date('2026-11-10T23:00') }, // 3 h enkel + 1 h kval
    { start: new Date('2026-12-23T14:00'), end: new Date('2026-12-23T22:00') }, // 3 h storhelg
    { start: new Date('2026-12-29T18:00'), end: new Date('2026-12-29T22:00') }, // extrapass, ligger som övertid
  ]
  const overtime = [
    { starts_at: '2026-11-10T23:00', ends_at: '2026-11-11T00:30' },
    { starts_at: '2026-12-29T18:00', ends_at: '2026-12-29T22:00' },
  ]
  const t = monthlyTotals(shifts, overtime, { salary: 43670 })
  assert.deepEqual([t['2026-11'].enkel, t['2026-11'].kval, t['2026-11'].storhelg], [180, 60, 0])
  assert.equal(t['2026-11'].otOther, 90)
  // extrapasset ger bara övertid, ingen OB
  assert.deepEqual([t['2026-12'].enkel, t['2026-12'].kval, t['2026-12'].storhelg, t['2026-12'].shifts], [0, 0, 180, 2])
  assert.equal(t['2026-12'].otDay + t['2026-12'].otOther, 240)
  assert.equal(t['2026-12'].ob.toFixed(2), (3 * 123.06).toFixed(2))
})
import { shiftOb, isLayover } from './overtime.js'
test('överliggning: obetald vila och kvartstid ger ingen OB', () => {
  const a = new Date('2026-11-04T19:23'), b = new Date('2026-11-05T11:05')
  assert.ok(isLayover(a, b))
  assert.ok(!isLayover(new Date('2026-11-04T22:00'), new Date('2026-11-05T06:00')))
  // M1L494: slut dag 1 22:34, start dag 2 08:14 → 19:23–22 enkel, 22–22:34 kvalificerad, sen vila
  assert.deepEqual(shiftOb(a, b, [], { end1: '22:34', start2: '08:14' }), { enkel: 157, kval: 34, storhelg: 0 })
  // slutar 21:00 → 21–22 kvartstid ger ingen OB
  assert.deepEqual(shiftOb(a, b, [], { end1: '21:00', start2: '08:14' }), { enkel: 97, kval: 0, storhelg: 0 })
  // slut 00:00 = midnatt efter dag 1: 19:23–22 enkel, 22–24 kvalificerad
  assert.deepEqual(shiftOb(a, b, [], { end1: '00:00', start2: '08:56' }), { enkel: 157, kval: 120, storhelg: 0 })
  // utan tider: vila antas 22–06
  assert.deepEqual(shiftOb(a, b, [], null), { enkel: 157, kval: 0, storhelg: 0 })
  // fredag: 19:23–22:34 och 08:14–11:10 kvalificerad, kvartstid 06–08:14 ger ingen OB (som lönespecen)
  assert.equal(shiftOb(new Date('2026-11-27T19:23'), new Date('2026-11-28T11:10'), [], { end1: '22:34', start2: '08:14' }).kval, 191 + 176)
  const t = monthlyTotals([{ title: 'M1L494', start: a, end: b }], [], {}, 15, {})
  assert.deepEqual([...t['2026-11'].missing], ['M1L494'])
  // tider gäller bara sin månad
  const t2 = monthlyTotals([{ title: 'M1L494', start: a, end: b }, { title: 'M1L494', start: new Date('2026-12-02T19:23'), end: new Date('2026-12-03T11:05') }], [], {}, 15, { '2026-11 M1L494': { end1: '22:34', start2: '08:14' } })
  assert.equal(t2['2026-11'].missing, undefined)
  assert.deepEqual([...t2['2026-12'].missing], ['M1L494'])
})

import { isPrelimDisp } from './ics.js'
import { isLayover as isLay } from './overtime.js'
test('disp utan tider får preliminärt 08–17, disp med tider och turer rörs inte', () => {
  const ev = (uid, title, a, b) => ['BEGIN:VEVENT', `UID:${uid}@sj`, `SUMMARY:${title}`, a, b, 'END:VEVENT']
  const ics = ['BEGIN:VCALENDAR',
    ...ev(1, 'Disp', 'DTSTART:20270124T000000', 'DTEND:20270125T000000'),
    ...ev(2, 'DISP', 'DTSTART;VALUE=DATE:20270126', 'DTEND;VALUE=DATE:20270127'),
    ...ev(3, 'Disp', 'DTSTART:20270128T061500', 'DTEND:20270128T143000'),
    ...ev(4, 'M1L548', 'DTSTART:20270129T000000', 'DTEND:20270130T000000'),
    'END:VCALENDAR'].join('\r\n')
  const [a, b, c, d] = parseIcs(ics)
  for (const x of [a, b]) {
    assert.equal(x.allDay, false)
    assert.equal(x.start.getHours(), 8); assert.equal(x.end.getHours(), 17); assert.equal(x.end.getDate(), x.start.getDate())
    assert.ok(!isLay(x.start, x.end))
    assert.ok(isPrelimDisp({ ...x, all_day: x.allDay }))
  }
  assert.equal(c.start.getHours(), 6); assert.equal(c.end.getMinutes(), 30)
  assert.ok(!isPrelimDisp({ ...c, all_day: false }))
  assert.equal(d.start.getHours(), 0); assert.equal(d.end.getDate(), 30)
})
