// Övertid-sidan ska visa OB och övertid per månad hämtat från jobbpassen i kalendern.
import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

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
const { default: Overtime } = await import('../src/components/Overtime.jsx')

describe('Övertid per månad', () => {
  it('räknar OB från jobbpass i schemat och visar övertiden i samma månad', () => {
    const household = { category_rules: [{ prefix: 'M1L', category: 'jobb' }] }
    const html = renderToString(createElement(Overtime, { householdId: 'h', me: { id: 'magnus' }, household })).replace(/<!-- -->/g, '')
    expect(html).toContain('OB och övertid per månad')
    expect(html).toContain('2 pass')
    expect(html).toContain('Fyll i tider för en överliggning')
    expect(html).toContain('Övertid 59 min')
  })
})
