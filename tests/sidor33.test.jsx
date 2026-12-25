// Sidorna som ändrades i 107–139 ska gå att rita upp och visa det nya
import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

vi.useFakeTimers({ now: new Date('2026-12-25T12:00:00'), toFake: ['Date'] })
vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {}, dispatchEvent() {} })
const tables = {
  cars: [{ id: 'c', household_id: 'h', name: 'Volvon', owner_share: 50, share_history: [], other_label: 'andra', created_at: '2026-01-01' }],
  car_costs: [
    { id: '1', car_id: 'c', day: '2026-11-03', amount: 1000, kind: 'service', shared: true, paid_by_household: 'h2', created_at: '2026-11-03T10:00:00Z' },
    { id: '2', car_id: 'c', day: '2025-11-03', amount: 700, kind: 'service', shared: true, paid_by_household: 'h', created_at: '2025-11-03T10:00:00Z' }],
  vab_days: [{ id: 'v1', kind: 'vab', child_id: 'k', day: '2026-12-01', parent_id: 'm', full_day: false, hours: 4 }, { id: 'v2', kind: 'vab', child_id: 'k', day: '2026-12-01', parent_id: 'n', full_day: false, hours: 4 }],
  subscriptions: [{ id: 's', name: 'Film', amount: 99, every_months: 1, renews_on: '2026-01-05', paid_by: 'm', bill_id: 'b' }],
  bills: [{ id: 'b', name: 'Film', amount: 99.5, kind: 'fixed', every_months: 1, month: '2026-12-01', paid_by: 'm' }],
  pantry_items: [{ id: 'p', name: 'Färs', place: 'kyl', best_before: '2026-11-20', created_at: '2026-11-18T10:00:00Z' }],
  shopping_lists: [{ id: 'l', name: 'Veckan', is_default: true }, { id: 'l2', name: 'Komplettera', is_refill: true }],
  events: [{ id: 'e', household_id: 'h', member_id: 'm', title: 'Träning', starts_at: '2026-12-01T18:00:00', ends_at: '2026-12-01T19:00:00', rrule: 'FREQ=WEEKLY' }]
}
const table = (t) => ({ rows: tables[t] || [], loading: false, insert: vi.fn(), update: vi.fn(), remove: vi.fn(), reload: vi.fn() })
vi.mock('../src/useTable', () => ({ useTable: (t) => table(t) }))
vi.mock('../src/supabase', () => ({ supabase: {} }))
const members = [{ id: 'm', household_id: 'h', name: 'Erik', role: 'parent', color: '#333' }, { id: 'n', household_id: 'h', name: 'Anna', role: 'parent', color: '#444' }, { id: 'k', household_id: 'h', name: 'Elsa', role: 'child', color: '#555' }]
const props = { householdId: 'h', members, people: [...members, { id: 'o', household_id: 'h2', name: 'Kim', phone: '0701234567', role: 'parent' }], me: members[0], household: { id: 'h', name: 'Familjen', theme: {} }, households: table('households'), membersTable: table('members'), custody: [], custodyTable: table('custody'), custodyExc: table('x'), guests: [], guestsTable: table('guests'), go: vi.fn(), setFocus: vi.fn(), focus: null,
  linked: { households: [{ household_id: 'h2', link_id: 'z', name: 'Familjen Å' }], people: [{ id: 'o', household_id: 'h2', name: 'Kim', phone: '0701234567' }] } }
tables.cars[0].link_id = 'z'
const show = async (file, extra = {}, name = 'default') => renderToString(createElement((await import(`../src/components/${file}.jsx`))[name], { ...props, ...extra })).replace(/<!-- -->/g, '')

describe('Sidorna', () => {
  it('Bilen: Swish och samma ord per månad', async () => {
    const h = await show('Car')
    expect(h).toContain('Swisha'); expect(h).toContain('Markera som reglerad'); expect(h).toContain('Per år')
  })
  it('VAB: en delad dag är en dag av 120', async () => { const h = await show('Vab'); expect(h).toContain('1 dag · 8 tim'); expect(h).toContain('1 av 120 dagar') })
  it('Abonnemang visar nästa förnyelse och att det är med i räkningarna', async () => { const h = await show('Subscriptions'); expect(h).toContain('5 jan'); expect(h).toContain('i räkningarna') })
  it('Ekonomi', async () => expect(await show('Finance')).toContain('Räkningar'))
  it('Familj utan plusknapp för barn', async () => { const h = await show('Family'); expect(h).not.toContain('class="fab"'); expect(h).toContain('Ändra familjens namn') })
  it('Skafferiet frågar om gamla varor', async () => expect(await show('Pantry', { onOut: vi.fn() })).toContain('Kolla av 1 vara'))
  it('Snart samlar gamla varor på en rad', async () => { const h = await show('Notes', { bare: true }, 'Soon'); expect(h).toContain('1 vara hemma är nog slut'); expect(h).not.toContain('dagar sen') })
  it('Handla, Idag och Kalender', async () => {
    expect(await show('Shopping')).toContain('Handla')
    expect(await show('Today')).toContain('Erik')
    expect(await show('Calendar')).toContain('Importera schema')
  })
  it('Importrutan och händelseformuläret', async () => {
    expect(await show('ImportSheet', { events: table('events'), rules: [], onClose: vi.fn() })).toContain('Välj fil')
    const e = tables.events[0]
    const h = await show('EventForm', { events: table('events'), rules: [], onClose: vi.fn(), occ: { ...e, start: new Date('2026-12-08T18:00'), end: new Date('2026-12-08T19:00') } })
    expect(h).toContain('Den och framtida')
  })
  it('Statistik och Meddelanden', async () => { expect(await show('Stats')).toContain('Statistik'); expect(await show('Messages')).toContain('Familjen') })
})
