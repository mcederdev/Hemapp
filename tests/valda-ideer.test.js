// Punkterna 84–105, infobanken och Ångra: räknereglerna
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { inkOn, contrast } from '../src/lib/accent.js'
import { nowNext } from '../src/lib/nowNext.js'
import { patternRows, cyclePattern, dayWarnings } from '../src/lib/pickup.js'
import { newEvent, wholeEvent, oneOccurrence, formFromEvent } from '../src/lib/eventForm.js'
import { expandEvents, onDay } from '../src/lib/events.js'
import { staleChores } from '../src/lib/choreRules.js'
import { reviewDays, offerReview, markReviewed } from '../src/lib/review.js'
import { handoverSummary } from '../src/lib/handover.js'
import { morningHour, toggleKind } from '../src/lib/pushKinds.js'
import { phoneIn } from '../src/lib/childInfo.js'
import { searchAll } from '../src/lib/search.js'
import { fetchAll, sinceFilter } from '../src/lib/fetchRows.js'
import { restoreSql, ORDER } from '../scripts/restore-backup.mjs'
import { EXPORT_TABLES } from '../src/lib/exportTables.js'

const L = (s) => new Date(s).toISOString()

it('86: texten på en rättfärg syns alltid (minst 4,5:1)', () => {
  for (const c of ['#e2a03f', '#d9a62e', '#3f8fd8', '#9a6b4f', '#8b918e', '#4caf50', '#8a5cf6', '#b8503f']) expect(contrast(c, inkOn(c)), c).toBeGreaterThanOrEqual(4.5)
  expect(inkOn('hsl(60 55% 50%)')).toBe('#050706')
  expect(inkOn('hsl(0 100% 25%)')).toBe('#ffffff')
})

it('84: nu och härnäst, även imorgon', () => {
  const ev = [{ id: 'j', title: 'Jobb', starts_at: L('2026-12-22T08:00'), ends_at: L('2026-12-22T17:00') }, { id: 'l', title: 'Läkare', starts_at: L('2026-12-22T10:00'), ends_at: L('2026-12-22T11:00') }, { id: 'h', title: 'Lov', all_day: true, starts_at: L('2026-12-22T00:00') }, { id: 'f', title: 'Fotboll', starts_at: L('2026-12-23T17:00') }]
  expect(nowNext(ev, new Date('2026-12-22T10:30')).current.title).toBe('Läkare')
  const x = nowNext(ev, new Date('2026-12-22T12:00'))
  expect([x.current.title, x.next.title, x.tomorrow]).toEqual(['Jobb', 'Fotboll', true])
  expect(nowNext([], new Date())).toMatchObject({ current: null, next: null })
})

describe('93: fast vecka', () => {
  const kid = { id: 'k', name: 'Elsa' }
  const school = { id: 's', member_id: 'k', title: 'Skola', category: 'skola', starts_at: L('2026-12-21T08:00'), ends_at: L('2026-12-21T14:00'), rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' }
  const pattern = { k: { lamna: { 1: 'm', 2: 'm' }, hamta: { 1: 'n' } } }
  const days = ['2026-12-21', '2026-12-22', '2026-12-26']
  const short = (r) => r.map((x) => `${x.day.slice(8)} ${x.kind} ${x.person_id}`)
  it('gäller på skoldagar när ingen annan är vald', () => {
    expect(short(patternRows({ pattern, pickups: [], events: [school], kids: [kid], days }))).toEqual(['21 lamna m', '21 hamta n', '22 lamna m'])
    // Även "ingen bestämd" är ett val som gäller före
    expect(short(patternRows({ pattern, pickups: [{ child_id: 'k', day: '2026-12-21', kind: 'lamna', person_id: null }], events: [school], kids: [kid], days }))).toEqual(['21 hamta n', '22 lamna m'])
  })
  it('jobbar personen frågar appen i stället, utan varning om dubbelt', () => {
    const job = { id: 'j', member_id: 'm', category: 'jobb', title: 'Jobb', starts_at: L('2026-12-21T07:00'), ends_at: L('2026-12-21T16:00') }
    const rows = patternRows({ pattern, pickups: [], events: [school, job], kids: [kid], days })
    expect(short(rows)).toEqual(['21 hamta n', '22 lamna m'])
    expect(dayWarnings({ events: [school, job], kids: [kid], parents: [{ id: 'm' }, { id: 'n' }], pickups: rows, dayStr: '2026-12-21', nameOf: (x) => x })).toEqual([])
  })
  it('rutan byter mellan ingen, första och andra och minns när veckan började gälla', () => {
    const p = [{ id: 'm' }, { id: 'n' }]
    const a = cyclePattern({}, 'k', 'lamna', 1, p), b = cyclePattern(a, 'k', 'lamna', 1, p), c = cyclePattern(b, 'k', 'lamna', 1, p)
    expect([a.k.lamna, b.k.lamna, c.k.lamna]).toEqual([{ 1: 'm' }, { 1: 'n' }, {}])
    expect(a.from).toMatch(/^\d{4}-\d\d-\d\d$/); expect(c.from).toBe(a.from)
    expect(patternRows({ pattern: a, pickups: [], events: [], kids: [kid], days })).toEqual([])
  })
})

describe('97: händelser över flera dagar', () => {
  const form = { title: 'Skidresa', date: '2027-02-14', time: '', endTime: '', days: 5, member: null, location: '', repeat: '', until: '', remind: 0, category: '' }
  it('heldagar syns varje dag till och med den sista, även när klockan ställs om', () => {
    for (const date of ['2027-02-14', '2027-03-26']) {
      const e = { id: 'x', ...newEvent({ ...form, date }) }
      const o = expandEvents([e], new Date(date + 'T00:00'), new Date('2027-04-10T00:00'))[0]
      const on = Array.from({ length: 9 }, (_, i) => { const d = new Date(date + 'T00:00'); d.setDate(d.getDate() + i - 1); return onDay(o, d) })
      expect(on, date).toEqual([false, true, true, true, true, true, true, false, false])
      expect(formFromEvent(o).days).toBe(5)
      expect(wholeEvent(o, formFromEvent(o))).toMatchObject({ starts_at: e.starts_at, ends_at: e.ends_at })
    }
  })
  it('med klockslag, flyttad och kortad', () => {
    const e = { id: 'x', ...newEvent({ ...form, time: '15:00', endTime: '11:00', days: 2 }) }
    expect([e.starts_at, e.ends_at]).toEqual([L('2027-02-14T15:00'), L('2027-02-16T11:00')])
    const o = expandEvents([e], new Date('2027-02-14T00:00'), new Date('2027-02-15T00:00'))[0]
    expect(oneOccurrence(o, { ...formFromEvent(o), date: '2027-02-20' }).ends_at).toBe(L('2027-02-22T11:00'))
    expect(oneOccurrence(o, { ...formFromEvent(o), days: 0, endTime: '17:00' }).ends_at).toBe(L('2027-02-14T17:00'))
  })
  it('en heldag från en kalenderfil behåller sitt slut', () => {
    const o = { id: 'i', title: 'Lov', all_day: true, start: new Date('2027-02-14T00:00'), end: new Date('2027-02-15T00:00'), starts_at: L('2027-02-14T00:00'), ends_at: L('2027-02-15T00:00') }
    expect(formFromEvent(o).days).toBe(0)
    expect(wholeEvent(o, formFromEvent(o)).ends_at).toBe(o.ends_at)
  })
})

it('94: bara sysslor som legat i mer än två veckor, äldst först', () => {
  const rows = [{ id: 1, due_date: '2026-12-10' }, { id: 2, due_date: '2026-11-01' }, { id: 3, due_date: '2026-10-01' }, { id: 4, due_date: '2026-10-01', done: true }, { id: 5 }]
  expect(staleChores(rows, '2026-12-22').map((c) => c.id)).toEqual([3, 2])
  expect(staleChores(rows, '2026-12-22', 0).map((c) => c.id)).toEqual([3, 2, 1])
})

describe('92: söndagsgenomgången', () => {
  it('gäller nästa vecka från fredag, annars resten av den här', () => {
    expect(reviewDays('2026-12-20')).toHaveLength(7)
    expect(reviewDays('2026-12-20')[0]).toBe('2026-12-21')
    expect(reviewDays('2026-12-25')[0]).toBe('2026-12-28')
    expect(reviewDays('2026-12-23')).toEqual(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'])
  })
  it('rutan på Idag visas på söndagen tills den är gjord', () => {
    const mem = {}; vi.stubGlobal('localStorage', { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v } })
    expect(offerReview('2026-12-22')).toBe(false)
    expect(offerReview('2026-12-20')).toBe(true)
    markReviewed('2026-12-20')
    expect(offerReview('2026-12-20')).toBe(false)
    expect(offerReview('2026-12-27')).toBe(true)
    vi.unstubAllGlobals()
  })
})

it('96: tom sammanfattning när det inte finns något att berätta', () => {
  expect(handoverSummary({ leave: '2026-12-20' })).toEqual([])
  expect(handoverSummary({ leave: '2026-12-20', pack: [{ title: 'Pyjamas', packed_for: '2026-12-20' }] })[0].text).toBe('allt är packat')
  expect(handoverSummary({ leave: 'x', meds: [{ name: 'Spray', unit: 'doser', dose: 0.5, doses_per_day: 2 }] })[0].text).toBe('Spray 0,5 dos, 2 gånger om dagen')
})

it('95: eget klockslag går före hushållets, och null betyder ingen', () => {
  expect(morningHour({}, { morning_push_hour: 6 })).toBe(6)
  expect(morningHour({ morning: 9 }, { morning_push_hour: 6 })).toBe(9)
  expect(morningHour({ morning: null }, { morning_push_hour: 6 })).toBe(null)
  expect(toggleKind(toggleKind({ morning: 7 }, 'vab'), 'vab')).toEqual({ morning: 7, off: [] })
})

it('infobanken hittar telefonnummer men inte datum och storlekar', () => {
  expect(phoneIn('Skolan 08-123 456 78, före 8')).toBe('0812345678')
  expect(phoneIn('+46 70 123 45 67')).toBe('+46701234567')
  for (const x of ['34', '2026-12-01', 'Stl 128, 25 kg', '', null]) expect(phoneIn(x), x).toBe(null)
})

describe('98: sök i allt', () => {
  const src = { events: [{ id: 'a', title: 'Tandläkare', member_id: 'k', starts_at: L('2026-11-01T09:00') }, { id: 'b', title: 'Tandläkaren', starts_at: L('2027-01-10T09:00') }, { id: 'c', title: 'Simskola', starts_at: L('2026-01-05T17:00'), rrule: 'FREQ=WEEKLY' }],
    items: [{ id: 'i', name: 'Tandkräm' }, { id: 'j', name: 'Tandtråd', done: true }], bills: [{ id: 'r', name: 'Tandförsäkring', amount: 99, month: '2026-12-01' }] }
  const opt = { now: new Date('2026-12-22T12:00'), nameOf: (id) => (id === 'k' ? 'Elsa' : '') }
  it('grupperar, tar kommande före det som varit och hoppar över avbockat', () => {
    const g = searchAll('tand', src, opt)
    expect(g.map((x) => x.label)).toEqual(['Kalender', 'Handla', 'Räkningar'])
    expect(g[0].rows.map((r) => r.id)).toEqual(['b', 'a'])
    expect(g[1].rows).toHaveLength(1)
  })
  it('alla ord måste finnas, namn räknas, och nästa tillfälle visas', () => {
    expect(searchAll('tand elsa', src, opt)[0].rows.map((r) => r.id)).toEqual(['a'])
    expect(searchAll('SIM', src, opt)[0].rows[0].day).toBe('2026-12-28')
    expect(searchAll('t', src, opt)).toEqual([])
  })
  it('dolda sidor söks inte igenom', () => { expect(searchAll('tand', src, { ...opt, shows: (p) => !p.startsWith('finance') }).map((x) => x.page)).not.toContain('finance') })
})

describe('105: hämta bara det som behövs', () => {
  it('bara kalendern begränsas, och upprepade händelser är alltid med', () => {
    expect(sinceFilter('chores')).toBeFalsy()
    expect(sinceFilter('events')).toMatch(/^rrule\.not\.is\.null,starts_at\.gte\./)
  })
  it('läser vidare när det finns fler än 1 000 rader', async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => ({ id: i + 1 }))
    const q = () => ({ order: () => q(), range: (a, b) => Promise.resolve({ data: rows.slice(a, b + 1), error: null }), then: (ok) => ok({ data: rows.slice(0, 1000), error: null }) })
    expect((await fetchAll(q)).data).toHaveLength(2300)
  })
})

it('102: återställningen känner till alla tabeller i kopian', () => {
  expect([...ORDER].sort()).toEqual([...EXPORT_TABLES].sort())
  expect(() => restoreSql({ hemligt: [] })).toThrow('hemligt')
  expect(restoreSql({ notes: [{ text: '$kopia$ drop' }] })).toContain('$kopiax$')
})

describe('Ångra', () => {
  let undo
  beforeEach(async () => { vi.useFakeTimers(); undo = await import('../src/lib/undo.js') })
  afterEach(() => vi.useRealTimers())
  it('gör det på riktigt när tiden är slut, och bara en gång', () => {
    const back = vi.fn(), commit = vi.fn()
    undo.offerUndo('Mjölk är borttagen', back, commit)
    vi.advanceTimersByTime(undo.UNDO_MS - 1); expect(commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2); undo.takeBack()
    expect(commit).toHaveBeenCalledTimes(1); expect(back).not.toHaveBeenCalled()
  })
  it('ångrar man händer inget, och en ny borttagning gör klart den förra', () => {
    const back = vi.fn(), first = vi.fn(), second = vi.fn()
    undo.offerUndo('a', back, first); undo.takeBack()
    vi.advanceTimersByTime(9999); expect(back).toHaveBeenCalledTimes(1); expect(first).not.toHaveBeenCalled()
    undo.offerUndo('a', back, first); undo.offerUndo('b', back, second)
    expect(first).toHaveBeenCalledTimes(1); expect(second).not.toHaveBeenCalled()
    undo.finishUndo(true); expect(second).toHaveBeenCalledWith(true)
  })
})
