// Statistik → Arbetstid: betald tid ur IVU-tjänster och kalendern, kvartstid ¼, obetalt 0, övertid ovanpå.
import { describe, it, expect } from 'vitest'
import { parseIvuLine, ivuDutyRows } from '../src/lib/ivuDuties.js'
import { paidByMonth, sumMonths, TURSNITT_MONTH, TURSNITT_DAY } from '../src/lib/paidTime.js'

const duty = (line) => ({ ...ivuDutyRows([line], 'm', 'h')[0] })

describe('IVU-rader', () => {
  it('fyller luckorna mellan raster med arbete', () => {
    const d = parseIvuLine('2026-01-05|M1L484|09:20|19:31|12:44-16:12 Kvartstid')
    expect(d.kind).toBe('tur')
    expect(d.segments.map((s) => s.type)).toEqual(['arbete', 'kvartstid', 'arbete'])
  })
  it('överliggning med vila över midnatt', () => {
    const d = parseIvuLine('2026-01-01|M1L550|18:26|12:07+|22:00-06:00 Obetald; 06:00-08:56 Kvartstid')
    expect(d.endDay).toBe('2026-01-02')
    expect(d.segments).toEqual([
      { type: 'arbete', s: 18 * 60 + 26, e: 22 * 60 },
      { type: 'obetalt', s: 22 * 60, e: 30 * 60 },
      { type: 'kvartstid', s: 30 * 60, e: 32 * 60 + 56 },
      { type: 'arbete', s: 32 * 60 + 56, e: 36 * 60 + 7 },
    ])
  })
  it('andra tjänster och heldagar borta', () => {
    expect(parseIvuLine('2026-01-22|22/01/2026|09:00|17:00|').kind).toBe('annan')
    expect(parseIvuLine('2026-03-25|25/03/2026–27/03/2026|01:00|23:59+|').kind).toBe('franvaro')
    expect(parseIvuLine('datum|tur|start|slut|raster')).toBeNull()
  })
})

describe('betald tid per månad', () => {
  it('kvartstid ¼, obetalt 0', () => {
    const m = paidByMonth([], [], {}, [duty('2026-01-01|M1L550|18:26|12:07+|22:00-06:00 Obetald; 06:00-08:56 Kvartstid')])['2026-01']
    // 18:26–22:00 = 214, 08:56–12:07 = 191, kvartstid 176 min → 44
    expect(m.kvartsClock).toBe(176)
    expect(m.paid).toBe(214 + 191 + 44)
  })
  it('övertid in i kvartstiden blir hel tid och räknas inte två gånger', () => {
    const d = duty('2026-01-05|M1L484|09:20|19:31|12:44-16:12 Kvartstid')
    const ot = [{ starts_at: new Date(2026, 0, 5, 12, 44).toISOString(), ends_at: new Date(2026, 0, 5, 13, 4).toISOString() }]
    const without = paidByMonth([], [], {}, [d])['2026-01']
    const withOt = paidByMonth([], ot, {}, [d])['2026-01']
    expect(withOt.ot).toBe(20)
    expect(withOt.paid - without.paid).toBe(20 - 5) // 20 min som var ¼ (5 min) är nu hela 20
  })
  it('IVU går före kalendern samma dag, frånvaro räknas inte', () => {
    const cal = [{ shift: { title: 'M1L484', start: new Date(2026, 0, 5, 9, 20), end: new Date(2026, 0, 5, 19, 31) }, day: '2026-01-05', endDay: '2026-01-05', plan: null }]
    const m = paidByMonth(cal, [], {}, [duty('2026-01-05|M1L484|09:20|19:31|12:44-16:12 Kvartstid'), duty('2026-01-25|25/01/2026|01:00|23:59|')])['2026-01']
    expect(m.shifts).toBe(1)
    expect(m.absent).toBe(1)
  })
  it('kalenderpass utan turregister räknas helt', () => {
    const cal = [{ shift: { title: 'M1L490', start: new Date(2026, 10, 3, 15, 20), end: new Date(2026, 10, 3, 23, 11) }, day: '2026-11-03', endDay: '2026-11-03', plan: null }]
    expect(paidByMonth(cal)['2026-11'].paid).toBe(7 * 60 + 51)
  })
  it('tursnittet', () => {
    expect(TURSNITT_MONTH).toBe(144 * 60)
    expect(TURSNITT_DAY).toBe(456)
    expect(sumMonths([{ paid: 60, ordinary: 60, kvartsClock: 0, kvartsPaid: 0, ot: 0, shifts: 1, days: 1, register: 1, unsure: 0, other: 0, absent: 0 }]).months).toBe(1)
  })
})

it('raster efter midnatt som är senare på klockan än turstarten', () => {
  const d = parseIvuLine('2026-12-21|M1L550|10:27|11:06+|17:14-18:54 Fulltid; 22:01-06:00 Obetald; 06:00-07:45 Kvartstid; 10:53-11:00 Disp')
  expect(d.segments.at(-2)).toEqual({ type: 'disp', s: 1440 + 653, e: 1440 + 660 })
})
