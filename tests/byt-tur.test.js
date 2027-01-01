// Byt tur: skriv turnumret, tiderna hämtas ur turförteckningen för den dagen.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { tourName, swapTour } from '../src/lib/tourSwap.js'
import { planImport, isTourTitle } from '../src/lib/ics.js'

const reg = JSON.parse(readFileSync(new URL('./fixtures/turregister-2026-12.json', import.meta.url), 'utf8'))
const regs = { '2026-12': reg }

describe('turnumret', () => {
  it('stora och små bokstäver och mellanslag spelar ingen roll, stationen läggs till', () => {
    expect(tourName('544', 'M1L')).toBe('M1L544')
    expect(tourName('m1l 544', 'M1L')).toBe('M1L544')
    expect(tourName('jo1', 'M1L')).toBe('M1LJO1')
    expect(tourName('M1L021i', 'M1L')).toBe('M1L021I')
  })
})

describe('swapTour', () => {
  it('hämtar start och slut för dagen', () => {
    expect(swapTour(regs, '524', '2026-12-16')).toMatchObject({ name: 'M1L524', start: '05:26', end: '14:07', endNextDay: false, otherDay: null })
    expect(swapTour(regs, 'm1l524', '2026-12-05')).toMatchObject({ start: '05:20', end: '13:56' })
  })
  it('exakt namn med slutbokstav går före', () => {
    expect(swapTour(regs, '021I', '2026-12-14').name).toBe('M1L021I')
    expect(swapTour(regs, '021', '2026-12-14').name).toBe('M1L021I') // bara I-varianten går den dagen
  })
  it('överliggning: slutet hämtas ur dag 2 dagen efter', () => {
    expect(swapTour(regs, '548', '2026-12-28')).toMatchObject({ start: '17:26', end: '10:07', endNextDay: true })
  })
  it('går turen inte den dagen används närmaste dag, och det sägs', () => {
    const r = swapTour(regs, '554', '2026-12-05')
    expect(r).toMatchObject({ name: 'M1L554', otherDay: 3, start: '20:26', endNextDay: true, end: '12:07' })
  })
  it('fel: saknad månad, okänd tur, tomt', () => {
    expect(swapTour(regs, '524', '2027-02-03').error).toBe('missing')
    expect(swapTour(regs, '999', '2026-12-16')).toMatchObject({ error: 'notfound', name: 'M1L999' })
    expect(swapTour(regs, '  ', '2026-12-16').error).toBe('empty')
  })
})

describe('.ics-import efter ett byte', () => {
  const ev = { id: 'e1', household_id: 'h', ics_uid: 'x_1', title: 'M1L544', starts_at: '2027-01-20T14:26:00.000Z', ends_at: '2027-01-20T23:07:00.000Z', member_id: 'm' }
  const file = [{ uid: 'x_1', title: 'M1L021', start: new Date('2027-01-20T09:27:00Z'), end: new Date('2027-01-20T16:14:00Z'), allDay: false, rrule: null, exdates: [] }]
  it('behåll våra namn: den bytta turens tider står kvar', () => {
    const p = planImport(file, [ev], { householdId: 'h', memberId: 'm' })
    expect(p.rows).toHaveLength(0)
    expect(p.renamed).toHaveLength(1)
  })
  it('ta filens namn: filens tur och tider gäller', () => {
    const p = planImport(file, [ev], { householdId: 'h', memberId: 'm', takeNames: true })
    expect(p.rows[0]).toMatchObject({ title: 'M1L021', starts_at: '2027-01-20T09:27:00.000Z' })
  })
  it('vanliga namn påverkas inte', () => {
    expect(isTourTitle('M1L544')).toBe(true)
    expect(isTourTitle('Tandläkare')).toBe(false)
    expect(isTourTitle('FP')).toBe(false)
  })
})
