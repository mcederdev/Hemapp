// Hela flödet som i App.jsx: schemafil → jobbpass → tur i registret → försening → övertid och OB per månad
import { test, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { eventsFromIcs, guessPrefix, pickShifts } from '../src/lib/shifts.js'
import { shiftTours, trainSuggestions, autoLayovers, suggestionNote } from '../src/lib/trainOvertime.js'
import { monthlyTotals, tourKey } from '../src/lib/overtime.js'
import { tourTrains } from '../src/lib/turregister.js'

const ics = (evs) => ['BEGIN:VCALENDAR', ...evs.flatMap(([title, s, e], i) => ['BEGIN:VEVENT', `UID:t${i}@test`, `SUMMARY:${title}`, `DTSTART:${s}`, `DTEND:${e}`, 'END:VEVENT']), 'BEGIN:VEVENT', 'UID:x@test', 'SUMMARY:Tandläkare', 'DTSTART:20261221T100000', 'DTEND:20261221T110000', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:y@test', 'SUMMARY:Ledig', 'DTSTART;VALUE=DATE:20261222', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')

test('schema utan turregister: OB räknas, andra händelser hoppas över', () => {
  const events = eventsFromIcs(ics([['M1L380', '20261220T070800', '20261220T160000'], ['M1L380', '20261219T190000', '20261220T020000']]))
  expect(events).toHaveLength(3)
  const prefix = guessPrefix(events)
  expect(prefix).toBe('M1L')
  const shifts = pickShifts(events, prefix)
  expect(shifts).toHaveLength(2)
  const t = monthlyTotals(shifts, [], { salary: 0 }, 0, {})['2026-12']
  expect(t.shifts).toBe(2)
  expect(t.kval).toBeGreaterThan(0) // helg
})

// SJ:s turregister ligger inte i repot. Peka på en tolkad fil: TURREGISTER_JSON=/sökväg/till/register.json npm test
const regFile = process.env.TURREGISTER_JSON || '/saknas'
test.skipIf(!existsSync(regFile))('försenat sista tåg ger övertid efter turslut, med orsak', () => {
  const reg = { month: '2026-12', tours: JSON.parse(readFileSync(regFile, 'utf8')) }
  const regs = { '2026-12': reg }
  const events = eventsFromIcs(ics([['M1L380', '20261220T070800', '20261220T170000']]))
  const shifts = pickShifts(events, '', regs) // hittas via registret även utan prefix
  expect(shifts).toHaveLength(1)
  const plain = shiftTours(shifts, regs, [])
  expect(plain[0].plan).toBeTruthy()
  const trains = tourTrains(plain[0].plan)
  const last = trains[trains.length - 1]
  const [h, m] = last.arr.split(':').map(Number)
  const act = new Date(2026, 11, 20, h, m + 12)
  const rows = [{ train: last.train, dep_day: last.depDay, arr_day: last.arrDay, adv_dep: last.dep, adv_arr: last.arr, act_arr: act.toISOString(), tv_adv_arr: null, canceled: false, reason: 'Signalfel' }]
  const tours = shiftTours(shifts, regs, rows)
  const sug = trainSuggestions(tours, [], [])
  expect(sug).toHaveLength(1)
  expect(sug[0].minutes).toBe(12)
  expect(sug[0].kind).toBe('turslut')
  expect(sug[0].reason).toBe('Signalfel')
  expect(suggestionNote(sug[0])).toBe(`Tåg ${last.train} försenat 12 min, signalfel`) // motiveringen i IVU, utan "efter turslut"
  expect(suggestionNote(sug[0], 'Växelfel i Lund.')).toBe(`Tåg ${last.train} försenat 12 min, växelfel i Lund`)
  const ot = sug.map((x) => ({ starts_at: x.start.toISOString(), ends_at: x.end.toISOString(), free_day: false }))
  const t = monthlyTotals(shifts, ot, { salary: 35000 }, 0, autoLayovers(tours, tourKey))['2026-12']
  expect(t.otDay + t.otOther).toBe(12)
  expect(t.ot).toBeGreaterThan(0)
  expect(monthlyTotals(shifts, ot, { salary: 35000 }, 15, {})['2026-12'].otCount).toBe(0) // 15-minutersregeln
})
