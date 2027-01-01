// Övertid-sidan ska visa OB och övertid per månad hämtat från jobbpassen i kalendern.
import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

// Låst till den 15:e: den 1:a i månaden ligger dag 02 i framtiden och övertiden hamnar inte i Att göra.
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(new Date(new Date().getFullYear(), new Date().getMonth(), 15, 12))
const now = new Date()
const DAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-02`
const tables = {
  overtime_settings: [{ member_id: 'magnus', salary: 43670 }],
  overtime: [{ id: 'o', member_id: 'magnus', day: DAY, starts_at: `${DAY}T23:00:00`, ends_at: `${DAY}T23:59:00` }],
  events: [
    { id: 'j', member_id: 'magnus', title: 'M1L494', starts_at: `${DAY}T14:00:00`, ends_at: `${DAY}T23:00:00` },
    { id: 'l', member_id: 'magnus', title: 'M1L494', starts_at: `${DAY.slice(0, 8)}05T19:23:00`, ends_at: `${DAY.slice(0, 8)}06T11:05:00` },
    { id: 'x', member_id: 'magnus', title: 'Tandläkare', starts_at: `${DAY}T19:00:00`, ends_at: `${DAY}T20:00:00` },
  ],
}
vi.mock('../src/useTable', () => ({ useTable: (t) => ({ rows: tables[t] || [], insert: vi.fn(), update: vi.fn(), loading: false }) }))
vi.mock('../src/supabase', () => ({ supabase: {} }))
const { default: Overtime, MonthRow } = await import('../src/components/Overtime.jsx')
const { monthlyTotals } = await import('../src/lib/overtime.js')

describe('Övertid per månad', () => {
  it('räknar OB från jobbpass i schemat och visar övertiden i samma månad', () => {
    const household = { category_rules: [{ prefix: 'M1L', category: 'jobb' }] }
    const html = renderToString(createElement(Overtime, { householdId: 'h', me: { id: 'magnus' }, household })).replace(/<!-- -->/g, '')
    // Förslag A: summa överst, Att göra-lista, månaderna i en utfällbar rad
    expect(html).toContain('hittills + planerat')
    expect(html).toContain('Att göra')
    expect(html).toContain('1 överliggning saknar tider')
    expect(html).toContain('Rapportera 1 pass')
    expect(html).toContain('Per månad')
    expect(html).toContain('Lön, satser och visning')
  })
  it('månadsraden visar OB-passen och övertiden när den fälls ut', () => {
    const k = DAY.slice(0, 7)
    const shifts = [{ start: new Date(`${DAY}T14:00:00`), end: new Date(`${DAY}T23:00:00`), title: 'M1L524' }, { start: new Date(`${DAY.slice(0, 8)}05T19:23:00`), end: new Date(`${DAY.slice(0, 8)}06T11:05:00`), title: 'M1L494' }]
    const months = monthlyTotals(shifts, tables.overtime, tables.overtime_settings[0], 0, {})
    const html = renderToString(createElement(MonthRow, { k, x: months[k], now: k, defaultOpen: true })).replace(/<!-- -->/g, '')
    expect(html).toContain('2 pass')
    expect(html).toContain('Övertid 59 min')
  })
})
