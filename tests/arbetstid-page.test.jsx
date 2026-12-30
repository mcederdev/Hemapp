// Statistik → Arbetstid: år, månader, kvartstid och tursnittet syns.
import { it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { ivuDutyRows } from '../src/lib/ivuDuties.js'
vi.mock('../src/supabase', () => ({ supabase: {} }))
const rows = {
  work_duties: ivuDutyRows(['2026-01-05|M1L484|09:20|19:31|12:44-16:12 Kvartstid', '2026-02-07|M1L536|11:26|20:07|15:01-16:55 Fulltid'], 'm', 'h'),
  overtime: [{ member_id: 'm', starts_at: new Date(2026, 0, 5, 19, 31).toISOString(), ends_at: new Date(2026, 0, 5, 19, 41).toISOString() }],
}
vi.mock('../src/useTable', () => ({ useTable: (t) => ({ rows: rows[t] || [], loading: false, reload: () => {} }) }))
const { default: WorkStats } = await import('../src/components/WorkStats.jsx')

it('visar betald tid per år och månad', () => {
  const html = renderToString(createElement(WorkStats, { householdId: 'h', me: { id: 'm' }, household: {}, shifts: [] })).replace(/<!-- -->/g, '')
  // jan: 10 h 11 min − ¾ av 3 h 28 min (2 h 36 min) + 10 min övertid = 7 h 45 min. feb: 8 h 41 min.
  expect(html).toContain('7,8 h')
  expect(html).toContain('8,7 h')
  expect(html).toContain('16,4 h')
  expect(html).toContain('betald tid 2026')
  expect(html).toContain('mot 144 h')
  expect(html).toContain('tursnitt 7 h 36 min')
  expect(html).toContain('januari')
})
