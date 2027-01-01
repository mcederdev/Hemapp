// Turregistret från SJ (december 2026, ett urval turer) kopplat mot jobbpassen i kalendern.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { baseTour, findVariant, tourPlan, tourTrains, layoverTimes, delayOvertime } from '../src/lib/turregister.js'

const reg = JSON.parse(readFileSync(new URL('./fixtures/turregister-2026-12.json', import.meta.url), 'utf8'))
const regs = { '2026-12': reg }
const tid = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

describe('koppla pass till tur', () => {
  it('slutbokstaven får skilja: M1L021E i kalendern är M1L021I i registret', () => {
    expect(baseTour('M1L021E')).toBe('M1L021')
    expect(findVariant(regs, 'M1L021E', '2026-12-14').name).toBe('M1L021I')
  })
  it('väljer variant efter datum', () => {
    const a = tourPlan(regs, 'M1L524', '2026-12-16'), b = tourPlan(regs, 'M1L524', '2026-12-02')
    expect(a.segments.find((s) => s.type === 'kvartstid')).toMatchObject({ s: 543, e: 658 }) // 09:03–10:58
    expect(b.segments.some((s) => s.type === 'kvartstid')).toBe(false) // betald rast den dagen
  })
  it('överliggning: dag 1 och dag 2 med tåg och vila', () => {
    const p = tourPlan(regs, 'M1L548', '2026-12-11', '2026-12-12')
    expect(tourTrains(p).map((t) => `${t.train} ${t.depDay} ${t.dep}–${t.arr}`)).toEqual(['548 2026-12-11 18:08–20:52', '523 2026-12-12 09:02–11:53'])
    expect(layoverTimes(p, '2026-12-11')).toMatchObject({ end1: '21:00', start2: '08:56' })
  })
  it('tur som saknas i registret ger null', () => {
    expect(tourPlan(regs, 'M1LR09', '2026-12-09')).toBe(null)
  })
})

describe('övertid av försenade tåg', () => {
  const ot = (title, d1, d2, delays) => delayOvertime(tourPlan(regs, title, d1, d2), d1, delays).map((x) => `${x.train} ${tid(x.from)}–${tid(x.to)} ${x.kind}`)
  it('sista tåget sent: övertid efter turslut', () => {
    expect(ot('M1L524', '2026-12-16', '2026-12-16', { 527: 25 })).toEqual(['527 14:07–14:32 turslut'])
  })
  it('sent in mot kvartstid: de uppätna minuterna blir övertid', () => {
    expect(ot('M1L524', '2026-12-16', '2026-12-16', { 524: 20 })).toEqual(['524 09:03–09:23 kvartstid'])
  })
  it('sent in mot betald rast: ingen övertid', () => {
    expect(ot('M1L542', '2026-12-25', '2026-12-25', { 542: 30 })).toEqual([])
  })
  it('sent in mot obetald rast på hemmastationen efter Köpenhamn', () => {
    expect(ot('M1L021E', '2026-12-14', '2026-12-14', { 538: 18 })).toEqual(['538 13:14–13:32 obetalt'])
  })
  it('överliggning: lång försening äter kvartstid och sedan obetald vila', () => {
    expect(ot('M1L548', '2026-12-11', '2026-12-12', { 548: 80 })).toEqual(['548 21:00–22:20 kvartstid+obetalt'])
  })
  it('extra minut i Malmö läggs bara på sena tåg som slutar där', () => {
    const MC = { MC: 1 }
    const full = (title, d1, d2, delays) => delayOvertime(tourPlan(regs, title, d1, d2), d1, delays, MC)
    // 527 slutar i Malmö C: 25 min sent enligt Trafikverket = 26 min sent, även i motiveringen
    expect(full('M1L524', '2026-12-16', '2026-12-16', { 527: 25 })).toMatchObject([{ train: '527', delay: 26, extra: 1, from: 847, to: 873 }])
    // andra stationer: ingen extra minut (524 slutar i Lund)
    expect(full('M1L524', '2026-12-16', '2026-12-16', { 524: 20 })).toMatchObject([{ train: '524', from: 543, to: 563, extra: 0 }])
    // i tid: ingen extra minut
    expect(full('M1L524', '2026-12-16', '2026-12-16', { 527: 0 })).toEqual([])
    // utan stationstillägg som förut (kollegasidan)
    expect(ot('M1L524', '2026-12-16', '2026-12-16', { 527: 25 })).toEqual(['527 14:07–14:32 turslut'])
  })
  it('försening som är större än pausen fortsätter inte förbi nästa tåg', () => {
    // 529 sent 70 min in mot disp 15:31–16:26 (55 min betald): ingen övertid, nästa tåg räknas för sig
    expect(ot('M1L021E', '2026-12-14', '2026-12-14', { 529: 70 })).toEqual([])
  })
})

describe('serverns kopia', () => {
  it.each(['train-times', 'min-tur'])('är samma fil i %s', (fn) => {
    const a = readFileSync(new URL('../src/lib/turregister.js', import.meta.url), 'utf8')
    const b = readFileSync(new URL(`../supabase/functions/${fn}/turregister.js`, import.meta.url), 'utf8')
    expect(b).toBe(a)
  })
})

describe('förslag i appen', async () => {
  const { shiftTours, trainSuggestions, autoLayovers, delayOf } = await import('../src/lib/trainOvertime.js')
  const shift = { key: 'a', title: 'M1L524', start: new Date(2026, 11, 16, 5, 26), end: new Date(2026, 11, 16, 14, 7) }
  const late = { train: '527', dep_day: '2026-12-16', arr_day: '2026-12-16', adv_arr: '13:53', act_arr: new Date(2026, 11, 16, 14, 18).toISOString() }
  it('försening räknas mot Trafikverkets annonserade tid, annars turens', () => {
    expect(delayOf(late)).toBe(25)
    expect(delayOf({ ...late, tv_adv_arr: new Date(2026, 11, 16, 13, 55).toISOString() })).toBe(23)
    expect(delayOf({ ...late, act_arr: null })).toBe(null)
  })
  it('sent sista tåg blir ett förslag efter turslut, och föreslås inte igen när det är tillagt eller nekat', () => {
    const tours = shiftTours([shift], regs, [late])
    const [x] = trainSuggestions(tours)
    expect(x).toMatchObject({ train: '527', delay: 26, kind: 'turslut', minutes: 26, extra: 1 })
    expect(x.start.getHours() * 60 + x.start.getMinutes()).toBe(14 * 60 + 7)
    expect(trainSuggestions(tours, [{ starts_at: x.start.toISOString() }])).toEqual([])
    expect(trainSuggestions(tours, [], [x.key])).toEqual([])
  })
  it('orsaken följer med förslaget och skrivs i anteckningen (Malmö: +1 min även i texten)', async () => {
    const { suggestionNote } = await import('../src/lib/trainOvertime.js')
    const [x] = trainSuggestions(shiftTours([shift], regs, [{ ...late, reason: 'Signalfel' }]))
    expect(x.reason).toBe('Signalfel')
    expect(suggestionNote(x)).toBe('Tåg 527 försenat 26 min, signalfel')
    expect(suggestionNote(x, 'Spårhalka, godståg blockerade. ')).toBe('Tåg 527 försenat 26 min, spårhalka, godståg blockerade')
    const [y] = trainSuggestions(shiftTours([shift], regs, [late]))
    expect(suggestionNote(y)).toBe('Tåg 527 försenat 26 min')
  })
  it('överliggningens tider tas ur registret', () => {
    const lay = { key: 'b', title: 'M1L548', start: new Date(2026, 11, 11, 17, 26), end: new Date(2026, 11, 12, 12, 7) }
    expect(autoLayovers(shiftTours([lay], regs, []), (d, t) => `2026-12 ${t}`)).toEqual({ '2026-12 M1L548': { end1: '21:00', start2: '08:56', auto: true } })
  })
})

describe('kalendern går före registret', () => {
  it('25/12 börjar M1L542 14:26 enligt kalendern: varianten som börjar 14:26 används', () => {
    expect(tourPlan(regs, 'M1L542', '2026-12-25').segments[0].s).toBe(880) // registrets variant den dagen: 14:40
    const p = tourPlan(regs, 'M1L542', '2026-12-25', '2026-12-25', 14 * 60 + 26)
    expect(p.segments[0].s).toBe(866)
    expect(tourTrains(p).map((t) => `${t.train} ${t.depDay} ${t.dep}–${t.arr}`)).toEqual(['542 2026-12-25 15:08–17:55', '545 2026-12-25 20:02–22:53'])
  })
  it('finns ingen variant med kalenderns starttid används dagens', () => {
    expect(tourPlan(regs, 'M1L524', '2026-12-16', '2026-12-16', 7 * 60).segments[0].s).toBe(326)
  })
})
