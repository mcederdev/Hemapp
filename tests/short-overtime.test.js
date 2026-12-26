import { describe, it, expect } from 'vitest'
import { isShortOt, otMinutes, monthlyTotals } from '../src/lib/overtime.js'

const row = (day, from, to) => ({ starts_at: new Date(`${day}T${from}`).toISOString(), ends_at: new Date(`${day}T${to}`).toISOString(), free_day: false })

describe('övertid under 6 minuter', () => {
  it('1–5 min är kort, 6 min och mer är det inte', () => {
    expect(isShortOt(row('2026-12-03', '23:52', '23:54'))).toBe(true)
    expect(isShortOt(row('2026-12-03', '12:00', '12:05'))).toBe(true)
    expect(isShortOt(row('2026-12-03', '12:00', '12:06'))).toBe(false)
    expect(otMinutes(row('2026-12-04', '12:07', '12:26'))).toBe(19)
    // förslag från tågdata har start/end i stället för starts_at/ends_at
    expect(isShortOt({ start: new Date('2026-12-14T13:14'), end: new Date('2026-12-14T13:17') })).toBe(true)
  })
  it('månadssumman räknar med korta övertider men håller isär dem', () => {
    const t = monthlyTotals([], [row('2026-12-04', '12:07', '12:26'), row('2026-12-11', '21:01', '21:04'), row('2026-12-12', '12:07', '12:08')], { salary: 43670 }, 0)
    const d = t['2026-12']
    expect(d.otCount).toBe(3)
    expect(d.otShortCount).toBe(2)
    expect(d.otShortMin).toBe(4)
    expect(d.otShortDay + d.otShortOther).toBe(4)
    expect(d.otShort).toBeGreaterThan(0)
    expect(d.otShort).toBeLessThan(d.ot)
  })
})

import { splitOvertime, overtimePay, hours2 } from '../src/lib/overtime.js'
import { delayOvertime } from '../src/lib/turregister.js'

describe('försening in i kvartstid', () => {
  it('8 mars 2026: 70 min i kvartstid blir 0,88 h och 518,71 kr', () => {
    // söndag 20:03–21:13 = kvalificerad (annan tid), månadslön 42 440
    const sp = splitOvertime(new Date('2026-03-08T20:03'), new Date('2026-03-08T21:13'), { minMinutes: 0, kvartsMin: 70 })
    expect(sp.clock).toBe(70)
    expect(hours2(sp.other)).toBe(0.88)
    expect(overtimePay(sp, { salary: 42440 }).toFixed(2)).toBe('518.71')
  })
  it('utan kvartstid räknas hela tiden, avrundad till två decimaler', () => {
    const sp = splitOvertime(new Date('2026-03-08T20:03'), new Date('2026-03-08T21:13'), { minMinutes: 0 })
    expect(overtimePay(sp, { salary: 42440 }).toFixed(2)).toBe((1.17 * 42440 / 72).toFixed(2))
  })
  it('förslaget vet hur många minuter som låg i kvartstid', () => {
    const plan = { segments: [
      { type: 'tag', train: '548', s: 1088, e: 1253, day: '2026-12-11' },
      { type: 'gangtid', s: 1255, e: 1261, day: '2026-12-11' },
      { type: 'kvartstid', s: 1261, e: 1320, day: '2026-12-11' },
      { type: 'obetalt', s: 1320, e: 1440, day: '2026-12-11' },
    ] }
    const [x] = delayOvertime(plan, '2026-12-11', { 548: 70 })
    expect(x.kind).toBe('kvartstid+obetalt')
    expect(x.kvarts).toBe(59)
    expect(x.to - x.from).toBe(70)
  })
})
