// Påhittad familj och en databas i minnet som svarar som Supabase. Allt annat på nätet stoppas.
import { test as base, expect } from '@playwright/test'

export const NOW = new Date('2026-12-20T15:20:00+01:00') // en söndag
const pad = (n) => String(n).padStart(2, '0')
export const day = (d) => { const x = new Date(NOW.getTime() + d * 86400000); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}` }
const at = (d, hm) => `${day(d)}T${hm}:00+01:00`
const H = '11111111-1111-4111-8111-111111111111', H2 = '11111111-1111-4111-8111-222222222222', USER = '22222222-2222-4222-8222-222222222222', LINK = '33333333-3333-4333-8333-333333333333'

export function family() {
  let n = 0
  const id = () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const R = (o) => ({ id: id(), household_id: H, created_at: '2026-12-01T10:00:00Z', ...o })
  const E = id(), A = id(), K = id(), week = id(), refill = id(), car = id(), cust = id(), bill = id()
  return {
    ids: { erik: E, anna: A, elsa: K },
    households: [{ id: H, name: 'Familjen Ek', invite_code: 'ABCD1234', created_at: '2026-11-01T10:00:00Z', kr_per_star: 5, morning_push_hour: 7, theme: {}, hidden_dishes: [], member_order: [], category_rules: [], pickup_pattern: {} }],
    members: [['Erik', E, 'parent', '#4f7cff', USER], ['Anna', A, 'parent', '#e0567a', null], ['Elsa', K, 'child', '#f2a03d', null]].map(([name, mid, role, color, user_id]) => ({ id: mid, household_id: H, user_id, name, role, color, monthly_income: 30000, phone: '0701234567', nicknames: {}, push_prefs: {}, created_at: '2026-11-01T10:00:00Z' })),
    events: [
      R({ title: 'Skola', member_id: K, category: 'skola', starts_at: at(1, '08:00'), ends_at: at(1, '14:00'), rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' }),
      R({ title: 'Jobb', member_id: E, category: 'jobb', starts_at: at(1, '07:00'), ends_at: at(1, '16:00') }),
      R({ title: 'Simskola', member_id: K, starts_at: at(0, '17:30'), ends_at: at(0, '18:15'), location: 'Badhuset' }),
      R({ title: 'Tandläkare', member_id: A, starts_at: at(16, '09:00'), ends_at: at(16, '09:45') })],
    chores: [['Dammsuga', null, 2], ['Tvätta', E, 0], ['Rensa förrådet', null, -30], ['Bädda sängen', K, 0]].map(([title, assigned_to, d]) => R({ title, assigned_to, due_date: day(d), done: false, stars: 0 })),
    shopping_lists: [R({ id: week, name: 'Veckohandling', is_default: true }), R({ id: refill, name: 'Komplettera', is_refill: true })],
    shopping_items: [['Mjölk', 'Mejeri', '2 l'], ['Bananer', 'Frukt & grönt', '6 st'], ['Pasta', 'Skafferi', null]].map(([name, section, qty]) => R({ name, section, qty, list_id: week, done: false, added_by: E })),
    item_catalog: ['Mjölk', 'Smör', 'Kaffe'].map((name, i) => R({ name, section: 'Mejeri', is_staple: true, times_added: 9 - i })),
    meal_plan: [R({ dish: 'Tacos', day: day(0) }), R({ dish: 'Pannkakor', day: day(1) })],
    bills: [R({ id: bill, name: 'Hyra', amount: 9800, paid_by: E, kind: 'fixed', month: '2026-12-01', every_months: 1 })],
    subscriptions: [R({ name: 'Film', amount: 99, every_months: 1, period: 'month', paid_by: E, bill_id: null })],
    medicines: [R({ member_id: K, name: 'Allergimedicin', unit: 'ml', bottle_size: 100, full_size: 100, dose: 5, doses_per_day: 1, times: [{ time: '08:00', amount: 5 }], opened_on: day(-6), remind_days: 5, spare: 1, notified_by: {} })],
    pantry_items: [R({ name: 'Ris', place: 'skafferi' }), R({ name: 'Grädde', place: 'kyl', best_before: day(2) })],
    notes: [R({ text: 'Kom ihåg paketen!', author: A, color: 'yellow' })],
    messages: [R({ text: 'Köper du tårtan?', author: A, link_id: null })],
    custody: [R({ id: cust, child_id: K, link_id: LINK, anchor: day(-7), every_days: 14, handover_time: '18:00', other_label: 'Kim', notified_by: {} })],
    household_links: [{ id: LINK, a: H, b: H2, created_at: '2026-11-01T10:00:00Z' }],
    cars: [R({ id: car, name: 'Volvon', link_id: LINK, owner_share: 50, other_label: 'Kim', share_history: [] })],
    car_costs: [{ id: id(), car_id: car, day: day(-5), amount: 800, kind: 'service', shared: true, paid_by_household: H, created_at: '2026-12-15T10:00:00Z' }],
    packing_items: [R({ child_id: K, title: 'Pyjamas', sort: 0, packed_for: null })],
    reminders: [R({ title: 'Byt batteri i brandvarnaren', emoji: '🔋', due_date: day(10), repeat_months: 12, remind_days: 14 })],
    birthdays: [R({ name: 'Mormor', day: '1950-02-03', year_known: true, remind_days: 14 })],
    child_info: [R({ child_id: K, kind: 'contact', title: 'Skolan', value: '08-123 45 67', shared: true, updated_at: '2026-12-01T10:00:00Z' })]
  }
}

// En rad per filter i adressen, t.ex. id=eq.5, day=gte.2026-12-01, or=(…)
const LISTS = (s) => s.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''))
const pass = (r, k, v) => {
  const [, op, arg] = v.match(/^(not\.is|eq|neq|in|is|gte|lte|gt|lt)\.(.*)$/) || []
  const x = r[k] ?? null
  if (op === 'eq') return String(x) === arg
  if (op === 'neq') return String(x) !== arg
  if (op === 'in') return LISTS(arg).includes(String(x))
  if (op === 'is') return x === null
  if (op === 'not.is') return x !== null
  if (x === null) return false
  return op === 'gte' ? String(x) >= arg : op === 'lte' ? String(x) <= arg : op === 'gt' ? String(x) > arg : op === 'lt' ? String(x) < arg : true
}
const SKIP = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict', 'or', 'and'])

export const test = base.extend({
  signedIn: [true, { option: true }],
  db: async ({}, use) => use(family()),
  page: async ({ page, context, db, signedIn }, use) => {
    await page.clock.install({ time: NOW })
    const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'erik@example.com' }
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const exp = Math.floor(NOW / 1000) + 360000
    const session = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: USER, exp, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 360000, expires_at: exp, user }
    if (signedIn) await context.addInitScript((s) => localStorage.setItem('sb-demo-auth-token', JSON.stringify(s)), session)
    await context.route((u) => !u.href.startsWith('http://localhost'), async (route) => {
      const q = route.request(), u = new URL(q.url())
      if (u.host !== 'demo.supabase.co') return route.abort()
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      const reply = (json, status = 200) => route.fulfill({ status, headers, json })
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (u.pathname.includes('/auth/')) return reply(user)
      if (u.pathname.includes('/rpc/linked')) return reply([])
      if (u.pathname.includes('/rpc/')) return reply([])
      if (!u.pathname.includes('/rest/')) return route.abort()
      const t = u.pathname.split('/').pop(), rows = (db[t] ||= [])
      const hit = (r) => [...u.searchParams].every(([k, v]) => SKIP.has(k) || pass(r, k, v))
      const one = (q.headers().accept || '').includes('vnd.pgrst.object')
      const out = (list) => (one ? (list.length ? reply(list[0]) : reply({ code: 'PGRST116', message: 'inga rader', details: '0 rows' }, 406)) : reply(list))
      if (q.method() === 'GET') return out(rows.filter(hit))
      const body = q.postDataJSON()
      if (q.method() === 'POST') {
        const made = (Array.isArray(body) ? body : [body]).map((v) => ({ id: crypto.randomUUID(), created_at: NOW.toISOString(), ...v }))
        rows.push(...made)
        return reply(made, 201)
      }
      if (q.method() === 'PATCH') { const changed = rows.filter(hit); changed.forEach((r) => Object.assign(r, body)); return reply(changed) }
      db[t] = rows.filter((r) => !hit(r)) // DELETE
      return reply([])
    })
    await context.routeWebSocket(/demo\.supabase/, () => {})
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await use(page)
    // Inget test är godkänt om appen kraschat någonstans på vägen
    expect(errors).toEqual([])
  }
})
export { expect }
export const open = async (page, tab) => { await page.goto(`/?tab=${tab}`); await expect(page.locator('main section, main .today').first()).toBeVisible() }
