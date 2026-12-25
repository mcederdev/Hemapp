// Kör hela notisfunktionen mot en påhittad databas i minnet och ser vilka notiser som går ut
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { gunzipSync } from 'node:zlib'

const sent = []
let tables, files, bucket
const cond = (r, expr) => { const m = expr.match(/^(\w+)\.(eq|in)\.\(?([^)]*)\)?$/); return m[2] === 'eq' ? String(r[m[1]]) === m[3] : m[3].split(',').includes(String(r[m[1]])) }
const from = (t) => {
  const f = []; let op = 'select', values, one = false, max = Infinity
  const cmp = (fn) => (k, v) => { f.push((r) => fn(r[k], v)); return q }
  const q = {
    select: () => q, order: () => q, range: () => q, limit: (n) => { max = n; return q },
    insert: (v) => { op = 'insert'; values = v; return q }, update: (v) => { op = 'update'; values = v; return q }, delete: () => { op = 'delete'; return q },
    eq: cmp((a, b) => a === b), is: cmp((a, b) => (a ?? null) === b), in: cmp((a, b) => b.includes(a)), gte: cmp((a, b) => a >= b), lte: cmp((a, b) => a != null && a <= b), lt: cmp((a, b) => a < b),
    or: (s) => { const parts = s.match(/\w+\.\w+\.(\([^)]*\)|[^,]*)/g); f.push((r) => parts.some((p) => cond(r, p))); return q },
    maybeSingle: () => { one = true; return q },
    then: (ok) => {
      if (!tables[t]) return ok({ data: null, error: { code: 'PGRST205', message: `${t} finns inte` } })
      const rows = tables[t].filter((r) => f.every((x) => x(r))).slice(0, max)
      if (op === 'insert') tables[t].push(values)
      if (op === 'update') rows.forEach((r) => Object.assign(r, values))
      return ok({ data: one ? rows[0] ?? null : structuredClone(rows), error: null })
    }
  }
  return q
}
const storage = {
  getBucket: async () => (bucket ? { data: {}, error: null } : { data: null, error: { message: 'saknas' } }),
  from: () => ({
    list: async () => ({ data: Object.keys(files).sort().reverse().map((name) => ({ name })), error: null }),
    upload: async (name, body) => { files[name] = body; return { error: null } },
    remove: async (names) => { for (const n of names) delete files[n] }
  })
}
vi.mock('npm:@supabase/supabase-js@2.119.0', () => ({ createClient: () => ({ from, storage }) }))
vi.mock('npm:web-push@3.6.7', () => ({ default: { setVapidDetails() {}, sendNotification: async (sub, body) => { sent.push({ to: sub.endpoint, ...JSON.parse(body) }) } } }))
let handler
vi.stubGlobal('Deno', { env: { get: () => 'x' }, serve: (h) => { handler = h } })
await import('../supabase/functions/send-reminders/index.ts')

const run = async (at) => {
  vi.setSystemTime(new Date(at)); sent.length = 0
  await handler(new Request('http://x', { method: 'POST', headers: { 'x-cron-secret': 's' }, body: '{}' }))
  return [...sent]
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  files = {}; bucket = true
  const home = { morning_push_hour: 7, last_morning_push: null, last_yearly_push: null, last_week_push: null, last_vab_push: null }
  tables = {
    app_secrets: [{ name: 'cron_secret', value: 's' }],
    households: [{ id: 'h', name: 'Familjen Ek', pickup_pattern: {}, ...home }, { id: 'h2', name: 'Kims hem', pickup_pattern: {}, ...home }],
    members: [
      { id: 'm', household_id: 'h', name: 'Erik', role: 'parent', push_prefs: {}, last_morning_push: null }, { id: 'n', household_id: 'h', name: 'Anna', role: 'parent', push_prefs: {}, last_morning_push: null },
      { id: 'k', household_id: 'h', name: 'Elsa', role: 'child', push_prefs: {}, last_morning_push: null }, { id: 'o', household_id: 'h2', name: 'Kim', role: 'parent', push_prefs: {}, last_morning_push: null }],
    push_subscriptions: [{ id: 1, household_id: 'h', member_id: 'm', endpoint: 'Erik' }, { id: 2, household_id: 'h', member_id: 'n', endpoint: 'Anna' }, { id: 3, household_id: 'h2', member_id: 'o', endpoint: 'Kim' }],
    household_links: [{ id: 'l', a: 'h', b: 'h2' }], shared_children: [{ link_id: 'l', child_id: 'k' }],
    // Elsa kommer till Ek söndagen 13 dec och åker till Kim söndagen 20 dec
    custody: [{ id: 'c', household_id: 'h', child_id: 'k', link_id: 'l', anchor: '2026-12-13', every_days: 7, handover_time: '18:00', other_label: 'Kim', notified_by: {} }],
    events: [
      { id: 'e1', household_id: 'h', member_id: 'k', title: 'Fotboll', starts_at: '2026-12-22T16:00:00Z', ends_at: '2026-12-22T17:00:00Z', remind_minutes: 0 },
      { id: 'e2', household_id: 'h', member_id: 'k', title: 'Skola', starts_at: '2026-12-21T07:00:00Z', ends_at: '2026-12-21T13:00:00Z', rrule: 'FREQ=DAILY', category: 'skola', remind_minutes: 0 },
      { id: 'e3', household_id: 'h', member_id: 'k', title: 'Bio före bytet', starts_at: '2026-12-20T12:00:00Z', remind_minutes: 0 }],
    medicines: [{ id: 'd', household_id: 'h', member_id: 'k', name: 'Allergimedicin', unit: 'ml', dose: 5, doses_per_day: 1, times: [{ time: '08:00', amount: 5 }], bottle_size: 500, opened_on: '2026-12-01', remind_days: 3, spare: 0 }],
    vab_days: [{ child_id: 'k', household_id: 'h', kind: 'vab', day: '2026-12-15', parent_id: 'm', reported: true }],
    packing_items: [{ household_id: 'h', child_id: 'k', title: 'Pyjamas', packed_for: '2026-12-20' }, { household_id: 'h', child_id: 'k', title: 'Gosedjur', packed_for: null }],
    chore_plans: [], chores: [{ household_id: 'h', title: 'Dammsuga', done: false, due_date: '2026-12-16' }], meal_plan: [], custody_exceptions: [], cars: [], reminders: [], birthdays: [], overtime_settings: [], overtime: []
  }
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
const titles = (list, who) => list.filter((x) => x.to === who).map((x) => x.title)

describe('morgonnotisen per person', () => {
  it('var och en får den när hen valt, en gång', async () => {
    tables.members[0].push_prefs = { morning: 9 }
    expect((await run('2026-12-16T06:05:00Z')).map((x) => x.to)).toEqual(['Anna']) // 07:05
    expect(await run('2026-12-16T06:10:00Z')).toEqual([])
    expect((await run('2026-12-16T08:05:00Z')).map((x) => x.to)).toEqual(['Erik'])
    expect(await run('2026-12-16T08:10:00Z')).toEqual([])
  })
  it('null ger ingen, och den andra får sin ändå', async () => {
    tables.members[1].push_prefs = { morning: null }
    expect((await run('2026-12-16T08:05:00Z')).map((x) => x.to)).toEqual(['Erik'])
  })
  it('skickas inte en gång till samma dag som ändringen körs', async () => {
    tables.households[0].last_morning_push = '2026-12-16'
    expect(await run('2026-12-16T08:05:00Z')).toEqual([])
    expect((await run('2026-12-17T08:05:00Z')).map((x) => x.to).sort()).toEqual(['Anna', 'Erik'])
  })
  it('fungerar som förut innan databasändringen är körd', async () => {
    for (const m of tables.members) { delete m.push_prefs; delete m.last_morning_push }
    expect((await run('2026-12-16T06:05:00Z')).map((x) => x.to)).toEqual(['Erik', 'Anna'])
    expect(await run('2026-12-16T06:10:00Z')).toEqual([])
  })
})

describe('kvällen före bytet', () => {
  it('hemmet barnet kommer till får sammanfattningen, det andra får packlistan', async () => {
    const out = await run('2026-12-19T17:05:00Z')
    const kim = out.find((x) => x.to === 'Kim')
    expect(kim.title).toBe('🔁 Imorgon kl 18:00 kommer Elsa hem till er')
    expect(kim.body.replace(/\u00a0/g, ' ')).toBe('💊 Medicin: Allergimedicin 5 ml kl 08:00\n🤒 Sjuk: 1 dag de senaste två veckorna, senast 15 dec\n🎒 Väskan: inte packat än: Gosedjur\n📅 Veckan: tis 17:00 Fotboll')
    expect(kim).not.toHaveProperty('kind')
    expect(out.find((x) => x.to === 'Erik' && x.title.includes('Imorgon')).body).toBe('🎒 Kvar att packa: Gosedjur')
  })
  it('den som stängt av byten slipper', async () => {
    tables.members[1].push_prefs = { off: ['handover'] }
    const out = await run('2026-12-19T17:05:00Z')
    expect(titles(out, 'Erik')).toHaveLength(1 + 1) // morgonnotisen och bytet
    expect(titles(out, 'Anna').some((x) => x.includes('Imorgon kl'))).toBe(false)
  })
})

it('söndagsnotisen öppnar genomgången', async () => {
  expect((await run('2026-12-20T18:05:00Z')).find((x) => x.title === 'Veckan som kommer').url).toBe('/?tab=review')
})

describe('säkerhetskopian', () => {
  it('görs en gång varje måndag, utan nycklar, och de åtta senaste sparas', async () => {
    for (const d of ['10-19', '10-26', '11-02', '11-09', '11-16', '11-23', '11-30', '12-07', '12-14']) files[`2026-${d}.json.gz`] = 'gammal'
    await run('2026-12-20T03:00:00Z')
    expect(files).not.toHaveProperty('2026-12-20.json.gz')
    await run('2026-12-21T03:00:00Z')
    expect(Object.keys(files).sort()).toEqual(['11-02', '11-09', '11-16', '11-23', '11-30', '12-07', '12-14', '12-21'].map((d) => `2026-${d}.json.gz`))
    const copy = JSON.parse(gunzipSync(files['2026-12-21.json.gz']).toString())
    expect(copy.tables.members).toHaveLength(4)
    expect(copy.tables).not.toHaveProperty('app_secrets')
    expect(copy.tables).not.toHaveProperty('push_subscriptions')
    files['2026-12-21.json.gz'] = 'orörd'
    await run('2026-12-21T04:00:00Z')
    expect(files['2026-12-21.json.gz']).toBe('orörd')
  })
  it('hoppas över när mappen inte finns', async () => { bucket = false; await run('2026-12-21T03:00:00Z'); expect(files).toEqual({}) })
})
