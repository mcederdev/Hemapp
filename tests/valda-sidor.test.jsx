// Nya sidor och rutor ska gå att rita upp, med och utan databasändring 049
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'

vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00'), toFake: ['Date'] }) // en söndag
vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {}, dispatchEvent() {} })
const L = (s) => new Date(s).toISOString()
const tables = {
  events: [{ id: 's', household_id: 'h', member_id: 'k', title: 'Skola', category: 'skola', starts_at: L('2026-12-14T08:00'), ends_at: L('2026-12-14T14:00'), rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' }, { id: 'e', household_id: 'h', member_id: 'm', title: 'Träning', starts_at: L('2026-12-20T18:00') }],
  chores: [{ id: 'c1', title: 'Rensa förrådet', due_date: '2026-11-01', done: false, assigned_to: 'm' }, { id: 'c2', title: 'Tvätta', due_date: '2026-12-22', done: false }],
  shopping_lists: [{ id: 'l', name: 'Veckan', is_default: true }, { id: 'l2', name: 'Komplettera', is_refill: true }],
  shopping_items: [{ id: 'i', list_id: 'l', name: 'Mjölk', done: false }],
  child_info: [{ id: 'x', household_id: 'h', child_id: 'k', kind: 'contact', title: 'Skolan', value: '08-123 45 67', shared: false, updated_at: L('2026-12-01T12:00') }],
  meal_plan: [{ id: 'p', day: '2026-12-21', dish: 'Pannkakor' }]
}
const table = (t) => ({ rows: tables[t] || [], loading: false, insert: vi.fn(), update: vi.fn(), remove: vi.fn(), drop: vi.fn(), reload: vi.fn() })
vi.mock('../src/useTable', () => ({ useTable: (t) => table(t) }))
vi.mock('../src/supabase', () => ({ supabase: {} }))
const members = [{ id: 'm', household_id: 'h', name: 'Erik', role: 'parent', color: '#333', push_prefs: { off: ['vab'] } }, { id: 'n', household_id: 'h', name: 'Anna', role: 'parent', color: '#444', push_prefs: {} }, { id: 'k', household_id: 'h', name: 'Elsa', role: 'child', color: '#555' }]
const base = { householdId: 'h', members, people: members, me: members[0], household: { id: 'h', name: 'Ek', theme: {}, morning_push_hour: 7, pickup_pattern: { from: '2026-12-01', k: { lamna: { 1: 'm' }, hamta: {} } } }, households: table('households'), membersTable: table('members'),
  custody: [{ id: 'cu', household_id: 'h', child_id: 'k', link_id: 'z', anchor: '2026-12-13', every_days: 14, handover_time: '18:00', other_label: 'Kim', exceptions: [] }], custodyTable: table('custody'), custodyExc: table('x'), guests: [], guestsTable: table('guests'), go: vi.fn(), setFocus: vi.fn(), focus: null,
  linked: { households: [{ household_id: 'h2', link_id: 'z', name: 'Kims hem' }], people: [] } }
const show = async (file, extra = {}, name = 'default') => renderToString(createElement((await import(`../src/components/${file}.jsx`))[name], { ...base, ...extra })).replace(/<!-- -->/g, '')
const old = { household: { id: 'h', name: 'Ek', theme: {}, morning_push_hour: 7 } }

beforeEach(() => { const mem = {}; vi.stubGlobal('localStorage', { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v } }) })

describe('sidorna', () => {
  it('Idag: härnäst, genomgången på söndag, sök och Inför bytet', async () => {
    const h = await show('Today')
    expect(h).toContain('Härnäst'); expect(h).toContain('Planera veckan'); expect(h).toContain('Sök i hela appen')
    expect(h.match(/class="pk-open"/g) || []).toHaveLength(1) // en fråga i taget
    expect(await show('Today', { custody: [{ ...base.custody[0], every_days: 8 }] })).toContain('Inför bytet')
  })
  it('Handla: skrivrutan ligger framme och hjälpen göms efter första gången', async () => {
    expect(await show('Shopping')).toContain('Lägg till i Veckan')
    expect(await show('Shopping')).toContain('Tryck på en vara för att ändra mängd')
    localStorage.setItem('hint:shopping', '1')
    const h = await show('Shopping')
    expect(h).not.toContain('Tryck på en vara för att ändra mängd'); expect(h).toContain('hint-btn')
  })
  it('Genomgången börjar med middagarna', async () => { const h = await show('Review'); expect(h).toContain('Vad äter vi?'); expect(h).toContain('Pannkakor'); expect(h).toContain('Föreslå resten') })
  it('Sysslor: börja om med gamla', async () => { const h = await show('Chores'); expect(h).toContain('Börja om med gamla sysslor'); expect(h).toContain('Flytta en vecka') })
  it('Lämna och hämta: fast vecka bara när databasen klarar det', async () => {
    expect(await show('Pickups', {}, 'PickupsPage')).toContain('Fast vecka'); expect(await show('Pickups', {}, 'PickupsPage')).toContain('· fast')
    expect(await show('Pickups', old, 'PickupsPage')).not.toContain('Fast vecka')
  })
  it('Om barnet: ring-knapp, delning, och ett lugnt besked före databasändringen', async () => {
    const h = await show('ChildInfo'); expect(h).toContain('tel:081234567'); expect(h).toContain('bara hos oss')
    expect(await show('ChildInfo', old)).toContain('när databasen är uppdaterad')
  })
  it('Inför bytet och Sök', async () => {
    expect(await show('HandoverSheet', { kid: members[2], fromHousehold: 'h', at: { date: '2026-12-21', time: '18:00' }, toUs: false, other: 'Kims hem' })).toContain('Öppna packlistan')
    expect(await show('SearchSheet')).toContain('Skriv minst två bokstäver')
  })
  it('Händelse över flera dagar', async () => {
    expect(await show('EventForm', { events: table('events'), date: '2026-12-22' })).toContain('+ Flera dagar')
    const occ = { id: 'r', title: 'Resa', all_day: true, start: new Date('2026-12-22T00:00'), end: new Date('2026-12-25T00:00'), starts_at: L('2026-12-22T00:00'), ends_at: L('2026-12-25T00:00') }
    const h = await show('EventForm', { events: table('events'), occ }); expect(h).toContain('Till och med'); expect(h).toContain('value="2026-12-24"')
  })
})
