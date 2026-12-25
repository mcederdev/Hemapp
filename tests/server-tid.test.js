// Servern går i UTC men påminnelserna ska följa svensk tid, även när klockan ställs om.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { spans, localDay, dayLines } from '../supabase/functions/send-reminders/swedish.js'

const tz = process.env.TZ
const weekly = { title: 'Fotboll', starts_at: '2026-12-07T07:00:00Z', ends_at: '2026-12-07T08:00:00Z', rrule: 'FREQ=WEEKLY' } // måndag 08–09 svensk vintertid
const day = (d) => [localDay(d), localDay(d, 1)]
const starts = (e, d) => spans(e, ...day(d)).map((o) => o.start.toISOString())

for (const zone of ['UTC', 'Europe/Stockholm', 'America/New_York']) {
  describe(`servern går i ${zone}`, () => {
    beforeAll(() => { process.env.TZ = zone })
    afterAll(() => { process.env.TZ = tz })
    it('tidszonen är verkligen bytt', () => expect(new Date('2027-01-15T12:00:00Z').getHours()).toBe({ UTC: 12, 'Europe/Stockholm': 13, 'America/New_York': 7 }[zone]))
    it('Fixad bugg: varje vecka 08:00 är 08:00 även efter 28 mars', () => {
      expect(starts(weekly, '2027-03-22')).toEqual(['2027-03-22T07:00:00.000Z'])
      expect(starts(weekly, '2027-03-29')).toEqual(['2027-03-29T06:00:00.000Z'])
      expect(dayLines([weekly], ...day('2027-03-29'))).toEqual(['08:00–09:00 Fotboll'])
    })
    it('borttagna tillfällen är borta även efter omställningen', () => {
      expect(starts({ ...weekly, exdates: ['2027-03-29T06:00:00Z'] }, '2027-03-29')).toEqual([])
    })
    it('dygnet är 23 timmar 28 mars och 25 timmar 31 oktober', () => {
      const h = (d) => (localDay(d, 1) - localDay(d)) / 3600000
      expect([h('2027-03-28'), h('2027-10-31'), h('2027-06-01')]).toEqual([23, 25, 24])
    })
    it('Fixad bugg: heldagar som upprepas finns med, bara på rätt dag', () => {
      const e = { title: 'Soptömning', all_day: true, starts_at: '2026-12-07T23:00:00Z', ends_at: '2026-12-08T23:00:00Z', rrule: 'FREQ=WEEKLY' }
      expect(dayLines([e], ...day('2027-03-30'))).toEqual(['Soptömning (heldag)'])
      expect(dayLines([e], ...day('2027-03-31'))).toEqual([])
    })
    it('nattpass visas som Dag2 och döljer heldagen Dag2', () => {
      const n = { title: 'Natt', starts_at: '2027-03-27T20:00:00Z', ends_at: '2027-03-28T05:00:00Z' }
      const d2 = { title: 'Dag2', all_day: true, starts_at: '2027-03-27T23:00:00Z' }
      expect(dayLines([n, d2], ...day('2027-03-28'))).toEqual(['Dag2 Natt till 07:00'])
    })
    it('sista dagen i en serie med UNTIL i UTC räknas med', () => {
      const e = { ...weekly, rrule: 'FREQ=WEEKLY;UNTIL=20270329T060000Z' }
      expect(starts(e, '2027-03-29')).toHaveLength(1)
      expect(starts(e, '2027-04-05')).toHaveLength(0)
    })
    it('första måndagen i månaden fungerar i notiserna', () => {
      const e = { ...weekly, rrule: 'FREQ=MONTHLY;BYDAY=1MO' }
      expect(starts(e, '2027-04-05')).toEqual(['2027-04-05T06:00:00.000Z'])
      expect(starts(e, '2027-04-12')).toEqual([])
    })
  })
}

it('servern och appen har exakt samma filer', () => {
  for (const f of ['rrule', 'custody', 'medicine', 'plans', 'yearly', 'handover', 'exportTables'])
    expect(readFileSync(`supabase/functions/send-reminders/${f}.js`, 'utf8'), f).toBe(readFileSync(`src/lib/${f}.js`, 'utf8'))
})
