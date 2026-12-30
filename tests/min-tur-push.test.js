// Push från servern (del 3). PÅHITTADE svar från Trafikverket, byggda efter datamodellen. Inte provat mot riktig data här.
import { describe, it, expect } from 'vitest'
import { groupRuns, pickRun, trainStatus } from '../supabase/functions/min-tur/live.js'
import { pushAlerts, triggerFor } from '../supabase/functions/min-tur/push.js'

const stations = { M: { name: 'Malmö C' }, Lu: { name: 'Lund C' }, Mlb: { name: 'Mellby' }, Hm: { name: 'Hässleholm C' }, Av: { name: 'Alvesta' } }
const at = (hm, s = '00') => `2026-12-28T${hm}:${s}.000+01:00`
const now = (hm) => Date.parse(at(hm))
// Tåg 506: Malmö 18:30, Lund 18:42/18:44, passerar Mellby 19:12 (ingen station), Hässleholm 19:18/19:20, Alvesta 20:05
function rows(extra = {}) {
  const r = (kind, sig, hm, adv = true) => ({
    AdvertisedTrainIdent: '506', ScheduledDepartureDateTime: '2026-12-28T00:00:00.000+01:00', InformationOwner: 'SJ', ActivityType: kind,
    LocationSignature: sig, AdvertisedTimeAtLocation: at(hm), Advertised: adv, ToLocation: [{ LocationName: 'Av', Order: 0 }], ...(extra[`${kind}|${sig}`] || {})
  })
  return [r('Avgang', 'M', '18:30'), r('Ankomst', 'Lu', '18:42'), r('Avgang', 'Lu', '18:44'), r('Avgang', 'Mlb', '19:12', false),
    r('Ankomst', 'Hm', '19:18'), r('Avgang', 'Hm', '19:20'), r('Ankomst', 'Av', '20:05')]
}
const run = (x, n) => pickRun(groupRuns(x), {}, n)
const ctx = (n) => ({ stations, codes: {}, events: [], now: n })
const alertsAt = (x, n, opts = {}) => { const r = run(x, n); return pushAlerts(r, trainStatus(r, null, ctx(n)), { now: n, name: (s) => stations[s]?.name, ...opts }) }
const done = (hm, plus = 0) => ({ TimeAtLocation: at(hm.replace(/\d\d$/, (m) => String(+m + plus).padStart(2, '0'))) })

describe('push före uppehåll', () => {
  it('Mellby är driftplatsen 6 min före Hässleholm', () => {
    const r = run(rows(), now('18:00'))
    const arr = r.rows.find((x) => x.LocationSignature === 'Hm' && x.ActivityType === 'Ankomst')
    expect(triggerFor(r.rows, arr).r.LocationSignature).toBe('Mlb')
    expect(triggerFor(r.rows, arr).gap).toBe(6 * 60_000)
  })

  it('passerad Mellby (4 min sent) → väntar till 5 min före Hässleholm, ankomst 19:22', () => {
    const x = rows({ 'Avgang|M': done('18:30', 4), 'Ankomst|Lu': done('18:42', 4), 'Avgang|Lu': done('18:44', 4), 'Avgang|Mlb': done('19:12', 4), 'Ankomst|Hm': { TrackAtLocation: '3' } })
    expect(alertsAt(x, now('19:16')).alerts.some((a) => a.kind === 'stop')).toBe(false)
    const stop = alertsAt(x, now('19:17')).alerts.find((a) => a.kind === 'stop')
    expect(stop.title).toBe('Hässleholm C om 5 min')
    expect(stop.body).toBe('Ankomst 19:22 · spår 3')
  })

  it('4 min tidigt vid Mellby → påminnelse 5 min före, ankomst 19:14', () => {
    const x = rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': done('18:42'), 'Avgang|Lu': done('18:44'), 'Avgang|Mlb': { TimeAtLocation: at('19:08') } })
    expect(alertsAt(x, now('19:08')).alerts.some((a) => a.kind === 'stop')).toBe(false)
    const stop = alertsAt(x, now('19:09')).alerts.find((a) => a.kind === 'stop')
    expect(stop.title).toBe('Hässleholm C om 5 min')
    expect(stop.body).toBe('Ankomst 19:14')
  })

  it('utan passage: när beräknad ankomst är 5 min bort', () => {
    const x = rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': done('18:42'), 'Avgang|Lu': done('18:44'), 'Ankomst|Hm': { EstimatedTimeAtLocation: at('19:25') } })
    expect(alertsAt(x, now('19:15')).alerts.some((a) => a.kind === 'stop')).toBe(false)
    expect(alertsAt(x, now('19:20')).alerts.find((a) => a.kind === 'stop').title).toBe('Hässleholm C om 5 min')
  })

  it('bara min del av tåget: inget för Alvesta när jag kliver av i Hässleholm', () => {
    const x = rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': done('18:42'), 'Avgang|Lu': done('18:44'), 'Avgang|Mlb': done('19:12'), 'Ankomst|Hm': done('19:18'), 'Avgang|Hm': done('19:20') })
    expect(alertsAt(x, now('20:00'), { toSig: 'Hm' }).alerts).toEqual([])
    expect(alertsAt(x, now('20:00')).alerts.find((a) => a.kind === 'stop').title).toBe('Alvesta om 5 min')
  })
})

describe('nytt spår och ökad försening', () => {
  it('spårbyte ger en notis, första gången sparas bara spåret', () => {
    const first = alertsAt(rows({ 'Ankomst|Hm': { TrackAtLocation: '3' } }), now('18:00'))
    expect(first.alerts).toEqual([])
    const second = alertsAt(rows({ 'Ankomst|Hm': { TrackAtLocation: '5' } }), now('18:05'), { memory: first.memory })
    const t = second.alerts.find((a) => a.kind === 'track')
    expect(t.title).toBe('Nytt spår 5 i Hässleholm C')
    expect(t.body).toContain('var spår 3')
  })

  it('försening mer än 5 min sedan sist ger notis, 5 inte', () => {
    const base = { 'Avgang|M': done('18:30', 2), 'Ankomst|Lu': done('18:42', 2), 'Avgang|Lu': done('18:44', 2) }
    const a = alertsAt(rows(base), now('18:50'))
    expect(a.memory.delay).toBe(2)
    const b = alertsAt(rows({ ...base, 'Avgang|Mlb': done('19:12', 7) }), now('19:19'), { memory: a.memory })
    expect(b.alerts.some((x) => x.kind === 'delay')).toBe(false)
    const c = alertsAt(rows({ ...base, 'Avgang|Mlb': done('19:12', 8) }), now('19:20'), { memory: a.memory })
    expect(c.alerts.find((x) => x.kind === 'delay').title).toBe('Tåg 506 nu 8 min sent')
    expect(c.memory.delay).toBe(8)
  })
})

describe('endast påstigande', () => {
  it('Lund ger notis 5 min före, fast ankomsten inte är annonserad', () => {
    const stop = alertsAt(rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': { Advertised: false } }), now('18:37')).alerts.find((a) => a.kind === 'stop')
    expect(stop.title).toBe('Lund C om 5 min')
    expect(stop.body).toBe("Avgång 18:44 · endast påstigande")
  })
})
