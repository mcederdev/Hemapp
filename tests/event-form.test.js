import { describe, it, expect } from 'vitest'
import { newEvent, oneOccurrence, wholeEvent, formFromEvent, repeatOf, eventTimes } from '../src/lib/eventForm.js'
import { expandEvents } from '../src/lib/events.js'
import { simpleRrule } from '../src/lib/rrule.js'

const L = (s) => new Date(s).toISOString()
const form = { title: 'Jobb', date: '2026-12-22', time: '21:00', endTime: '07:00', member: null, location: '', repeat: '', until: '', remind: 30, category: 'jobb' }
const occ = (e, day) => expandEvents([e], new Date(day + 'T00:00'), new Date(day + 'T23:59'))[0]

describe('nattpass', () => {
  it('Fixad bugg: 21–07 slutar nästa dag', () => {
    const e = newEvent(form)
    expect([e.starts_at, e.ends_at]).toEqual([L('2026-12-22T21:00'), L('2026-12-23T07:00')])
  })
  it('vanligt pass, inget slut och samma tid', () => {
    expect(newEvent({ ...form, time: '08:00', endTime: '16:00' }).ends_at).toBe(L('2026-12-22T16:00'))
    expect(eventTimes('2026-12-22', '08:00', '').ends).toBe(null)
    expect(eventTimes('2026-12-22', '08:00', '08:00').ends).toBe(null)
  })
})

describe('ändra händelse', () => {
  const single = { id: 'a', ...newEvent(form) }
  const weekly = { id: 'w', title: 'Simskola', starts_at: L('2026-12-01T17:30'), ends_at: L('2026-12-01T18:15'), rrule: 'FREQ=WEEKLY', remind_minutes: 30, exdates: [L('2026-12-08T17:30')], member_id: 'k' }

  it('öppna och spara utan ändring ger samma tider', () => {
    const o = occ(single, '2026-12-22')
    const v = wholeEvent(o, formFromEvent(o))
    expect(v).toMatchObject({ starts_at: single.starts_at, ends_at: single.ends_at, rrule: null, title: 'Jobb' })
    expect(v).not.toHaveProperty('reminded_at')
  })
  it('nattpass som blir dagpass slutar samma dag', () => {
    const o = occ(single, '2026-12-22')
    expect(wholeEvent(o, { ...formFromEvent(o), time: '08:00', endTime: '17:00' }).ends_at).toBe(L('2026-12-22T17:00'))
  })
  it('alla tillfällen: serien och undantagen flyttar med', () => {
    const o = occ(weekly, '2026-12-22')
    const v = wholeEvent(o, { ...formFromEvent(o), date: '2026-12-23', time: '16:00', endTime: '16:45' })
    expect(v).toMatchObject({ starts_at: L('2026-12-02T16:00'), ends_at: L('2026-12-02T16:45'), rrule: 'FREQ=WEEKLY', exdates: [L('2026-12-09T16:00')], reminded_at: null })
  })
  it('serie över sommartid behåller klockslaget', () => {
    const o = occ(weekly, '2027-04-06')
    expect(formFromEvent(o).time).toBe('17:30')
    expect(wholeEvent(o, formFromEvent(o)).starts_at).toBe(weekly.starts_at)
  })
  it('bara det här tillfället: fristående kopia utan upprepning', () => {
    const o = occ(weekly, '2026-12-22')
    const v = oneOccurrence(o, { ...formFromEvent(o), location: 'Badhuset' })
    expect(v).toMatchObject({ starts_at: L('2026-12-22T17:30'), rrule: null, location: 'Badhuset', member_id: 'k' })
    expect(v).not.toHaveProperty('exdates')
  })
  it('heldag över flera dagar och pass över mer än ett dygn behåller längden', () => {
    const trip = { id: 't', title: 'Resa', all_day: true, starts_at: L('2026-12-22T00:00'), ends_at: L('2026-12-25T00:00') }
    let o = occ(trip, '2026-12-22')
    expect(wholeEvent(o, { ...formFromEvent(o), date: '2026-12-23' }).ends_at).toBe(L('2026-12-26T00:00'))
    o = occ({ id: 'l', title: 'Jour', starts_at: L('2026-12-22T10:00'), ends_at: L('2026-12-23T11:00') }, '2026-12-22')
    expect(wholeEvent(o, formFromEvent(o)).ends_at).toBe(L('2026-12-23T11:00'))
  })
  it('importerad upprepning behålls om den inte ändras', () => {
    const o = occ({ ...weekly, rrule: 'FREQ=WEEKLY;BYDAY=TU;COUNT=20' }, '2026-12-22')
    expect(formFromEvent(o).repeat).toBe('keep')
    expect(wholeEvent(o, formFromEvent(o)).rrule).toBe('FREQ=WEEKLY;BYDAY=TU;COUNT=20')
  })
  it('känner igen appens egna upprepningar', () => {
    expect(repeatOf(simpleRrule('weekdays2', '2027-06-10'))).toEqual({ repeat: 'weekdays2', until: '2027-06-10' })
    expect(repeatOf(null)).toEqual({ repeat: '', until: '' })
  })
})
