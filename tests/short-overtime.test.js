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
