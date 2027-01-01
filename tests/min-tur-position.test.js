// Ankomst från tågets position och fart, skuggläge (position.js). Påhittade positioner längs en rak sträcka.
import { describe, it, expect } from 'vitest'
import { groupRuns, pickRun } from '../supabase/functions/min-tur/live.js'
import { routeLine, alongLine, timeToStop, physicsEta, mixEta, shadowTick } from '../supabase/functions/min-tur/position.js'

const MIN = 60_000
const at = (hm, s = '00') => `2026-12-28T${hm}:${s}.000+01:00`
const now = (hm, s) => Date.parse(at(hm, s))
// Rak sträcka norrut längs 13.7° E: A → B (driftplats, 10 km) → H (station, 20 km)
const lat = (kmNorth) => 56 + kmNorth / 110.57
const stations = { A: { name: 'A', lon: 13.7, lat: lat(0) }, B: { name: 'B', lon: 13.7, lat: lat(10) }, H: { name: 'Hässleholm C', lon: 13.7, lat: lat(20) } }
const route = [{ sig: 'A' }, { sig: 'B' }, { sig: 'H' }]
const line = routeLine(route, stations)
const pos = (kmNorth, hm, s, speed = null) => ({ at: now(hm, s), point: { lon: 13.7, lat: lat(kmNorth) }, speed })

describe('sträckan och positionen', () => {
  it('linjen genom driftplatserna får avstånd i km', () => {
    expect(line.map((p) => p.sig)).toEqual(['A', 'B', 'H'])
    expect(line[2].d).toBeCloseTo(20, 1)
  })
  it('positionen läggs på linjen, och en bit bredvid räknas som avstånd från linjen', () => {
    expect(alongLine(line, { lon: 13.7, lat: lat(15) }).d).toBeCloseTo(15, 1)
    expect(alongLine(line, { lon: 13.75, lat: lat(15) }).off).toBeGreaterThan(3)
  })
  it('tid till stopp: 180 km/h, 5 km kvar ≈ 2 min', () => {
    const s = timeToStop(5000, 180)
    expect(s).toBeGreaterThan(100)
    expect(s).toBeLessThan(160)
  })
})

describe('physicsEta', () => {
  it('ger ankomsten från fart och sträcka', () => {
    const r = physicsEta(line, pos(10, '19:10', '00', 180), 'H', { now: now('19:10', '10') })
    expect(r.d).toBeCloseTo(10, 1)
    expect((r.eta - now('19:10')) / MIN).toBeGreaterThan(3)
    expect((r.eta - now('19:10')) / MIN).toBeLessThan(5)
  })
  it('räknar farten ur förra positionen när Trafikverket utelämnar den', () => {
    const r = physicsEta(line, pos(11, '19:10', '20'), 'H', { now: now('19:10', '30'), prev: { at: now('19:10'), d: 10 } })
    expect(r.eta).not.toBeNull()  // 1 km på 20 s = 180 km/h
  })
  it('ingen ankomst när tåget står still, positionen är gammal eller ligger bredvid sträckan', () => {
    expect(physicsEta(line, pos(10, '19:10', '00', 5), 'H', { now: now('19:10') }).eta).toBeNull()
    expect(physicsEta(line, pos(10, '19:10', '00', 180), 'H', { now: now('19:13') })).toBeNull()
    expect(physicsEta(line, { ...pos(10, '19:10', '00', 180), point: { lon: 13.8, lat: lat(10) } }, 'H', { now: now('19:10') })).toBeNull()
  })
  it('blandningen är medelvärdet av dagens och sträcka/fart + 1 min, annars dagens', () => {
    expect(mixEta(10 * MIN, 8 * MIN)).toBe(9.5 * MIN)
    expect(mixEta(10 * MIN, null)).toBe(10 * MIN)
  })
})

describe('shadowTick', () => {
  const r = (kind, sig, hm, extra = {}) => ({
    AdvertisedTrainIdent: '506', ScheduledDepartureDateTime: '2026-12-28T00:00:00.000+01:00', InformationOwner: 'SJ', ActivityType: kind,
    LocationSignature: sig, AdvertisedTimeAtLocation: at(hm), Advertised: sig !== 'B', ToLocation: [{ LocationName: 'H', Order: 0 }], ...extra
  })
  const rows = (arrived = false) => [r('Avgang', 'A', '19:00', { TimeAtLocation: at('19:00') }), r('Avgang', 'B', '19:06', { TimeAtLocation: at('19:06') }),
    r('Ankomst', 'H', '19:12', arrived ? { TimeAtLocationWithSeconds: at('19:11', '30') } : {})]
  const runAt = (x, n) => pickRun(groupRuns(x), {}, n)

  it('sparar när dagens regel och blandningen hade skickat notisen, och ankomsten', () => {
    let shadow = {}, prev = null
    for (const hm of ['19:04', '19:05', '19:06', '19:07']) {
      const n = now(hm), km = 10 + (n - now('19:06')) / MIN * 2.5  // 150 km/h
      ;({ shadow, prev } = shadowTick(shadow, runAt(rows(), n), { line, pos: pos(km, hm, '00', 150), prev, now: n }))
    }
    const s = Object.values(shadow)[0]
    expect(s.sig).toBe('H')
    expect(s.today).toBe(now('19:06'))   // 19:12 - 6:00 ≤ 6,5 min
    expect(s.mix).not.toBeUndefined()
    expect(s.arr).toBeUndefined()
    ;({ shadow } = shadowTick(shadow, runAt(rows(true), now('19:12')), { line, now: now('19:12') }))
    expect(Object.values(shadow)[0].arr).toBe(now('19:11', '30'))
  })
  it('glömmer det som är äldre än 8 dygn', () => {
    const old = { x: { seen: now('19:00') - 9 * 86_400_000 } }
    expect(shadowTick(old, null, { now: now('19:00') }).shadow).toEqual({})
  })
})
