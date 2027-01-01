// Push från servern (del 3). PÅHITTADE svar från Trafikverket, byggda efter datamodellen. Inte provat mot riktig data här.
import { describe, it, expect } from 'vitest'
import { groupRuns, pickRun, trainStatus } from '../supabase/functions/min-tur/live.js'
import { pushAlerts, arrivalEta, addReminders, shouldPush, expiresIn } from '../supabase/functions/min-tur/push.js'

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
  const stopAt = (x, hm, opts) => alertsAt(x, now(hm), opts).alerts.find((a) => a.kind === 'stop')
  const toLund = { 'Avgang|M': done('18:30'), 'Ankomst|Lu': done('18:42'), 'Avgang|Lu': done('18:44') }

  it('passerad Mellby 4 min sent (19:16) → notis direkt, ankomst 19:22', () => {
    const late = { 'Avgang|M': done('18:30', 4), 'Ankomst|Lu': done('18:42', 4), 'Avgang|Lu': done('18:44', 4), 'Ankomst|Hm': { TrackAtLocation: '3' } }
    expect(stopAt(rows(late), '19:15')).toBeUndefined()
    const stop = stopAt(rows({ ...late, 'Avgang|Mlb': done('19:12', 4) }), '19:16')
    expect(stop.title).toBe('Hässleholm C om 6 min')
    expect(stop.body).toBe('Ankomst 19:22 · spår 3')
  })

  it('4 min tidigt vid Mellby → ankomst 19:14', () => {
    const stop = stopAt(rows({ ...toLund, 'Avgang|Mlb': { TimeAtLocation: at('19:08') } }), '19:08')
    expect(stop.title).toBe('Hässleholm C om 6 min')
    expect(stop.body).toBe('Ankomst 19:14')
  })

  it('prognosen flyttar inte notisen när tåget nyss har passerat något (524 mot Norrköping 30/12)', () => {
    for (const est of ['19:10', '19:25']) {
      const x = rows({ ...toLund, 'Avgang|Mlb': done('19:12'), 'Ankomst|Hm': { EstimatedTimeAtLocation: at(est) } })
      const stop = stopAt(x, '19:12')
      expect(stop.title).toBe('Hässleholm C om 6 min')
      expect(stop.why).toEqual({ eta: now('19:18'), from: 'passage', estimate: now(est) })
    }
  })

  it('ingen rapport på 15 min: prognosen gäller', () => {
    const x = rows({ ...toLund, 'Ankomst|Hm': { EstimatedTimeAtLocation: at('19:25') } })
    expect(stopAt(x, '19:18')).toBeUndefined()
    expect(stopAt(x, '19:19').why.from).toBe('prognos')
  })

  it('samma tåg i går körde in en minut från Mellby → en minut tidigare, aldrig mer', () => {
    const x = rows({ ...toLund, 'Avgang|Mlb': done('19:12') }), r = run(x, now('19:12'))
    const arr = r.rows.find((a) => a.LocationSignature === 'Hm' && a.ActivityType === 'Ankomst')
    const eta = (hm) => arrivalEta(r.rows, arr, { now: now('19:12'), before: rows({ 'Avgang|Mlb': done('19:12'), 'Ankomst|Hm': { TimeAtLocation: at(hm) } }) }).eta
    expect(eta('19:17')).toBe(now('19:17'))
    expect(eta('19:15')).toBe(now('19:17'))
    expect(eta('19:21')).toBe(now('19:18'))
  })

  it('kollen en gång i minuten ger alltid 5,5–6,5 min före beräknad ankomst', () => {
    for (let s = 0; s < 60; s += 7) {
      const x = rows({ ...toLund, 'Avgang|Mlb': { TimeAtLocation: at('19:05', String(s).padStart(2, '0')) } })
      let t = now('19:00'); while (!alertsAt(x, t).alerts.some((a) => a.kind === 'stop')) t += 60_000
      const lead = (now('19:11') + s * 1000 - t) / 60_000
      expect(lead).toBeGreaterThan(5); expect(lead).toBeLessThanOrEqual(6.5)
    }
  })

  it('bara min del av tåget: inget för Alvesta när jag kliver av i Hässleholm', () => {
    const x = rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': done('18:42'), 'Avgang|Lu': done('18:44'), 'Avgang|Mlb': done('19:12'), 'Ankomst|Hm': done('19:18'), 'Avgang|Hm': done('19:20') })
    expect(alertsAt(x, now('20:00'), { toSig: 'Hm' }).alerts).toEqual([])
    expect(alertsAt(x, now('20:00')).alerts.find((a) => a.kind === 'stop').title).toBe('Alvesta om 5 min')
  })
})

describe('klockans egen påminnelse som reserv', () => {
  const x = rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': done('18:42'), 'Avgang|Lu': done('18:44'), 'Avgang|Mlb': done('19:12', 2), 'Ankomst|Hm': { EstimatedTimeAtLocation: at('19:30') } })
  const withReminders = (x, n) => { const r = run(x, n); return addReminders(trainStatus(r, null, ctx(n)), r, { now: n }) }

  it('har samma nyckel och samma ankomst som serverns notis', () => {
    const n = now('19:14'), stop = alertsAt(x, n).alerts.find((a) => a.kind === 'stop')
    const hm = withReminders(x, n).stops.find((s) => s.signature === 'Hm')
    expect(hm.reminder).toEqual({ key: stop.key, eta: new Date(stop.why.eta).toISOString() })
    expect(hm.reminder.key.length).toBeLessThanOrEqual(64)   // Apples gräns, nyckeln är också notisens id på klockan
  })

  it('inte för uppehåll som servern redan har skickat eller jag har tryckt OK på', () => {
    const n = now('19:14'), r = run(x, n), key = alertsAt(x, n).alerts.find((a) => a.kind === 'stop').key
    const s = addReminders(trainStatus(r, null, ctx(n)), r, { now: n, handled: new Set([key]) })
    expect(s.stops.find((a) => a.signature === 'Hm').reminder).toBeUndefined()
    expect(s.stops.find((a) => a.signature === 'Av').reminder).toBeDefined()
  })

  it('bara en av servern och klockan skickar', () => {
    const a = { key: 'stop|506|d|Hm|1', kind: 'stop', why: { eta: now('19:20') } }, n = now('19:14')
    const k = a.key, sent = (c, last = n - 60_000) => ({ [k]: { at: last, n: c, last } })
    expect(shouldPush({}, a, n)).toBe(true)                                              // klockan har inte lagt den
    expect(shouldPush({ armed: { [k]: now('19:20') } }, a, n)).toBe(false)               // klockan har den
    expect(shouldPush({ armed: { [k]: now('19:18') }, sent: sent(1) }, a, n)).toBe(false) // inga upprepningar heller
    expect(shouldPush({ armed: { [k]: now('19:05') } }, a, n)).toBe(true)                // tåget har stått länge: ny notis
    expect(shouldPush({ acked: { [k]: n } }, a, n)).toBe(false)                          // OK på klockans egen
    expect(shouldPush({ sent: sent(1) }, a, n)).toBe(true)                               // upprepas tills OK, högst 3
    expect(shouldPush({ sent: sent(3) }, a, n)).toBe(false)
    expect(shouldPush({ sent: sent(1), acked: { [k]: n } }, a, n)).toBe(false)
  })

  it('en upprepning sparas inte av Apple när klockan saknar nät', () => {
    expect(expiresIn({ kind: 'stop', why: { eta: Date.now() + 360_000 } }, false)).toBe(30)
    expect(expiresIn({ kind: 'stop', why: { eta: Date.now() + 360_000 } }, true)).toBeCloseTo(360, -1)
    expect(expiresIn({ kind: 'delay' }, true)).toBe(600)
  })

  it('finns även för uppehåll med bara påstigning, men inte för passerade', () => {
    const s = withReminders(rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': { Advertised: false } }), now('18:35'))
    expect(s.stops.find((a) => a.signature === 'Lu').reminder.key).toBe(alertsAt(rows({ 'Avgang|M': done('18:30'), 'Ankomst|Lu': { Advertised: false } }), now('18:37')).alerts[0].key)
    expect(withReminders(x, now('19:14')).passedStops.every((a) => !a.reminder)).toBe(true)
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
