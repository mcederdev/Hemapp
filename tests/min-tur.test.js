// Tåginfo för klockan (supabase/functions/min-tur). Allt här använder PÅHITTADE svar från Trafikverket,
// byggda efter datamodellen. Inget är provat mot riktig data i de här testerna.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { groupRuns, pickRun, trainStatus, tourState, positionInfo, legEnds, carOrder, tourBreaks, breakTimes, disruptionsAhead, routeFrom, routeStops, sisterTrains, nameCauses, platformSide, platformLength, trainLength } from '../supabase/functions/min-tur/live.js'

const stations = {
  M: { name: 'Malmö C', lon: 13.0007, lat: 55.6096 },
  Lu: { name: 'Lund C', lon: 13.1868, lat: 55.7058 },
  Hm: { name: 'Hässleholm C', lon: 13.7640, lat: 56.1588 },
  Av: { name: 'Alvesta', lon: 14.5560, lat: 56.8990 },
  Lp: { name: 'Linköping C', lon: 15.6250, lat: 58.4163 },
  Cst: { name: 'Stockholm C', lon: 18.0580, lat: 59.3300 }
}
const codes = { ISA05: 'Signalställverk, RBC eller linjeblockering', ODJ01: 'Påkört vilt' }
const at = (d, hm, s = '00') => `${d}T${hm}:${s}.000+01:00`
// Tåg 526 Malmö C 07:08 → Linköping C 09:56 den 28 december
function run526(d = '2026-12-28', extra = {}) {
  const base = (kind, sig, hm) => ({
    AdvertisedTrainIdent: '526', ScheduledDepartureDateTime: `${d}T00:00:00.000+01:00`, InformationOwner: 'SJ', ActivityType: kind, LocationSignature: sig,
    AdvertisedTimeAtLocation: at(d, hm), FromLocation: [{ LocationName: 'M', Order: 0 }], ToLocation: [{ LocationName: 'Cst', Order: 0 }], ...(extra[`${kind}|${sig}`] || {})
  })
  return [base('Avgang', 'M', '07:08'), base('Ankomst', 'Lu', '07:20'), base('Avgang', 'Lu', '07:22'), base('Ankomst', 'Hm', '07:50'), base('Avgang', 'Hm', '07:52'),
    base('Ankomst', 'Av', '08:40'), base('Avgang', 'Av', '08:42'), base('Ankomst', 'Lp', '09:56'), base('Avgang', 'Lp', '09:58'), base('Ankomst', 'Cst', '11:40')]
}
const now = (d, hm) => Date.parse(at(d, hm))
const status = (rows, n, pos = null, events = []) => trainStatus(pickRun(groupRuns(rows), {}, n), pos, { stations, codes, events, now: n })

describe('läge för ett tåg', () => {
  it('ej avgånget: avgår från Malmö C, spår och ingen försening', () => {
    const rows = run526('2026-12-28', { 'Avgang|M': { TrackAtLocation: '2b' } })
    const s = status(rows, now('2026-12-28', '06:50'))
    expect(s.state).toBe('not_departed')
    expect(s.where).toMatchObject({ kind: 'origin', name: 'Malmö C' })
    expect(s.next).toMatchObject({ name: 'Malmö C', kind: 'departure', track: '2b' })
    expect(s.delayMinutes).toBe(0)
    expect(s.destination).toBe('Stockholm C')
    expect(s.speed).toBeNull()
  })

  it('ej avgånget men borde ha gått: förseningen räknas från avgångstiden', () => {
    const s = status(run526(), now('2026-12-28', '07:13'))
    expect(s.state).toBe('not_departed')
    expect(s.delayMinutes).toBe(5)
  })

  it('pågående: kör mellan stationer, plats från närmaste station, hastighet och nästa uppehåll', () => {
    const rows = run526('2026-12-28', {
      'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08'), TimeAtLocationWithSeconds: at('2026-12-28', '07:08', '20') },
      'Ankomst|Lu': { TimeAtLocation: at('2026-12-28', '07:20') }, 'Avgang|Lu': { TimeAtLocation: at('2026-12-28', '07:22') },
      'Ankomst|Hm': { EstimatedTimeAtLocation: at('2026-12-28', '07:51'), TrackAtLocation: '3' }
    })
    const pos = { Position: { WGS84: 'POINT (13.70 56.10)' }, Speed: 187, TimeStamp: at('2026-12-28', '07:44'), ModifiedTime: '2026-12-28T06:44:05.000Z' }
    const s = status(rows, now('2026-12-28', '07:45'), pos)
    expect(s.state).toBe('running')
    expect(s.where).toMatchObject({ kind: 'near', name: 'Hässleholm C' })
    expect(s.speed).toBe(187)
    expect(s.next).toMatchObject({ name: 'Hässleholm C', kind: 'arrival', track: '3', trackChanged: false })
    expect(s.delayMinutes).toBe(1)
    expect(s.stops.map((x) => x.name)).toEqual(['Hässleholm C', 'Alvesta', 'Linköping C', 'Stockholm C'])
    expect(s.passedStops.length).toBeGreaterThan(0)
    expect(s.passedStops.map((x) => x.name)).not.toContain('Hässleholm C')
  })

  it('driftplats utan resandeutbyte (Mellby): "passerade" med tid och försening, men inte som uppehåll', () => {
    const d = '2026-12-28'
    const rows = run526(d, {
      'Avgang|M': { TimeAtLocation: at(d, '07:08') }, 'Ankomst|Lu': { TimeAtLocation: at(d, '07:20') }, 'Avgang|Lu': { TimeAtLocation: at(d, '07:22') }
    })
    // Passager hos Trafikverket: Advertised false och ingen informationsägare
    const pass = (sig, hm, act) => ({ AdvertisedTrainIdent: '526', ScheduledDepartureDateTime: `${d}T00:00:00.000+01:00`, Advertised: false, ActivityType: 'Avgang', LocationSignature: sig, AdvertisedTimeAtLocation: at(d, hm), TimeAtLocation: at(d, act) })
    rows.push(pass('Väd', '07:40', '07:41'), pass('Mlb', '07:43', '07:46'))
    const pos = { Position: { WGS84: 'POINT (13.70 56.10)' }, Speed: 160, TimeStamp: at(d, '07:47'), ModifiedTime: '2026-12-28T06:47:00.000Z' }
    const s = trainStatus(pickRun(groupRuns(rows), {}, now(d, '07:47')), pos, { stations: { ...stations, Mlb: { name: 'Mellby', lon: 13.69, lat: 56.08 }, 'Väd': { name: 'Vätteryd', lon: 13.6, lat: 56.0 } }, codes, events: [], now: now(d, '07:47') })
    expect(groupRuns(rows)).toHaveLength(1)
    expect(s.state).toBe('running')
    expect(s.where).toMatchObject({ kind: 'passed', name: 'Mellby', delayMinutes: 3 })
    expect(s.delayMinutes).toBe(3)
    expect(s.stops.map((x) => x.name)).not.toContain('Mellby')
    expect(s.next).toMatchObject({ name: 'Hässleholm C' })
  })

  it('står vid station: läget är "står i" och uppehållet här visas med avgång och spår', () => {
    const rows = run526('2026-12-28', {
      'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') }, 'Ankomst|Lu': { TimeAtLocation: at('2026-12-28', '07:20') },
      'Avgang|Lu': { TrackAtLocation: '1' }
    })
    const s = status(rows, now('2026-12-28', '07:21'))
    expect(s.state).toBe('at_station')
    expect(s.where).toMatchObject({ kind: 'at', name: 'Lund C' })
    expect(s.here).toMatchObject({ name: 'Lund C', track: '1' })
    expect(s.next.name).toBe('Hässleholm C')
  })

  it('försenat: största av senaste verkliga tid, prognos och "borde redan ha varit där"', () => {
    const rows = run526('2026-12-28', {
      'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:15') },
      'Ankomst|Lu': { EstimatedTimeAtLocation: at('2026-12-28', '07:31') }
    })
    expect(status(rows, now('2026-12-28', '07:25')).delayMinutes).toBe(11)
    // Ingen ny prognos, men klockan har passerat planerad ankomst med 20 min
    const rows2 = run526('2026-12-28', { 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:15') } })
    expect(status(rows2, now('2026-12-28', '07:40')).delayMinutes).toBe(20)
  })

  it('ändrat spår: "Spårändrat" ger trackChanged men räknas inte som orsak', () => {
    const rows = run526('2026-12-28', {
      'Avgang|M': { TrackAtLocation: '4a', Deviation: [{ Code: 'ANA027', Description: 'Spårändrat' }] }
    })
    const s = status(rows, now('2026-12-28', '06:55'))
    expect(s.next).toMatchObject({ track: '4a', trackChanged: true })
    expect(s.reasons).toEqual([])
  })

  it('spår "X" på inställd avgång: ankomstens spår gäller (539 i Malmö, 2027-01-01)', () => {
    const rows = run526('2026-12-28', {
      'Ankomst|Lp': { TrackAtLocation: '6' },
      'Avgang|Lp': { TrackAtLocation: 'X', Canceled: true },
      'Ankomst|Cst': { TrackAtLocation: 'X', Canceled: true }
    })
    const s = status(rows, now('2026-12-28', '06:55'))
    expect(s.stops.find((x) => x.signature === 'Lp').track).toBe('6')
    expect(s.stops.find((x) => x.signature === 'Cst').track).toBeNull()
  })

  it('spår "X" visas aldrig, inte heller när det är det enda spåret', () => {
    const rows = run526('2026-12-28', { 'Avgang|M': { TrackAtLocation: 'x' } })
    expect(status(rows, now('2026-12-28', '06:50')).next.track).toBeNull()
  })

  it('avgångens spår gäller fortfarande när avgången går som vanligt', () => {
    const rows = run526('2026-12-28', { 'Ankomst|Lu': { TrackAtLocation: '2' }, 'Avgang|Lu': { TrackAtLocation: '1' } })
    expect(status(rows, now('2026-12-28', '06:55')).stops.find((x) => x.signature === 'Lu').track).toBe('1')
  })

  it('annonserad orsak: Fordonsfel är en orsak', () => {
    const rows = run526('2026-12-28', {
      'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:20') },
      'Ankomst|Lu': { Deviation: [{ Description: 'Fordonsfel' }, { Description: 'Kort tåg' }] }
    })
    expect(status(rows, now('2026-12-28', '07:25')).reasons).toEqual(['Fordonsfel'])
  })

  it('inställt helt', () => {
    const rows = run526().map((r) => ({ ...r, Canceled: true, Deviation: [{ Description: 'Inställt' }] }))
    const s = status(rows, now('2026-12-28', '07:00'))
    expect(s.state).toBe('canceled')
    expect(s.delayMinutes).toBe(0)
    expect(s.next).toBeNull()
  })

  it('inställt efter Hässleholm: delvis inställt, tåget slutar där', () => {
    const rows = run526('2026-12-28', {
      'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') }, 'Ankomst|Lu': { TimeAtLocation: at('2026-12-28', '07:20') },
      'Avgang|Lu': { TimeAtLocation: at('2026-12-28', '07:22') }, 'Ankomst|Hm': { TimeAtLocation: at('2026-12-28', '07:50') },
      'Avgang|Hm': { Canceled: true }, 'Ankomst|Av': { Canceled: true }, 'Avgang|Av': { Canceled: true }, 'Ankomst|Lp': { Canceled: true },
      'Avgang|Lp': { Canceled: true }, 'Ankomst|Cst': { Canceled: true }
    })
    const s = status(rows, now('2026-12-28', '07:55'))
    expect(s.state).toBe('arrived')
    expect(s.partlyCanceled).toBe(true)
  })

  it('framme', () => {
    const extra = {}
    for (const r of run526()) extra[`${r.ActivityType}|${r.LocationSignature}`] = { TimeAtLocation: r.AdvertisedTimeAtLocation }
    extra['Ankomst|Cst'] = { TimeAtLocation: at('2026-12-28', '11:44') }
    const s = status(run526('2026-12-28', extra), now('2026-12-28', '11:50'))
    expect(s.state).toBe('arrived')
    expect(s.delayMinutes).toBe(4)
    expect(s.next).toBeNull()
    expect(s.possibleReasons).toEqual([])
  })

  it('lämnat sista svenska stationen mot Köpenhamn: kör fortfarande, inget nästa uppehåll', () => {
    const d = '2026-12-27'
    const row = (kind, sig, hm, extra = {}) => ({ AdvertisedTrainIdent: '1053', ScheduledDepartureDateTime: `${d}T00:00:00.000+01:00`, InformationOwner: 'Skånetrafiken', ActivityType: kind, LocationSignature: sig, AdvertisedTimeAtLocation: at(d, hm), ToLocation: [{ LocationName: 'Dk.kh' }], ...extra })
    const rows = [row('Avgang', 'M', '10:30', { TimeAtLocation: at(d, '10:31') }), row('Ankomst', 'Hie', '10:38', { TimeAtLocation: at(d, '10:39') }), row('Avgang', 'Hie', '10:40', { TimeAtLocation: at(d, '10:41') })]
    const s = status(rows, now(d, '10:50'))
    expect(s.state).toBe('running')
    expect(s.beyondData).toBe(true)
    expect(s.where).toMatchObject({ kind: 'left', signature: 'Hie' })
    expect(s.next).toBeNull()
    expect(s.delayMinutes).toBe(1)
    // Tre timmar senare utan nya uppgifter: framme (i Danmark), inte kvar som körande
    const later = status(rows, now(d, '13:50'))
    expect(later.state).toBe('arrived')
    expect(later.beyondData).toBe(true)
  })

  it('saknad position: visar senaste station i stället och ingen hastighet', () => {
    const rows = run526('2026-12-28', { 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') } })
    const s = status(rows, now('2026-12-28', '07:12'), null)
    expect(s.state).toBe('running')
    expect(s.where).toMatchObject({ kind: 'left', name: 'Malmö C' })
    expect(s.speed).toBeNull()
    expect(s.positionAt).toBeNull()
  })

  it('fält som saknas helt (ToLocation, Deviation, Speed) gör inget fel', () => {
    const rows = run526().map(({ ToLocation, FromLocation, ...r }) => r)
    const s = status(rows, now('2026-12-28', '06:00'), { Position: { WGS84: 'POINT (13 55.6)' }, TimeStamp: at('2026-12-28', '05:59') })
    expect(s.destination).toBe('Stockholm C')
    expect(s.origin).toBe('Malmö C')
  })
})

describe('nattåg och samma nummer', () => {
  // Nattåg 94 avgår 22:00 den 27:e och kommer fram 06:30 den 28:e. ScheduledDepartureDateTime är den 27:e.
  const night = (kind, sig, d, hm, extra = {}) => ({
    AdvertisedTrainIdent: '94', ScheduledDepartureDateTime: '2026-12-27T00:00:00.000+01:00', InformationOwner: 'SJ', ActivityType: kind,
    LocationSignature: sig, AdvertisedTimeAtLocation: at(d, hm), ToLocation: [{ LocationName: 'M' }], ...extra
  })
  const rows = [night('Avgang', 'Cst', '2026-12-27', '22:00', { TimeAtLocation: at('2026-12-27', '22:00') }), night('Ankomst', 'Lp', '2026-12-28', '00:30', { TimeAtLocation: at('2026-12-28', '00:34') }),
    night('Avgang', 'Lp', '2026-12-28', '00:32', { TimeAtLocation: at('2026-12-28', '00:36') }), night('Ankomst', 'M', '2026-12-28', '06:30')]

  it('gårdagens nattåg hittas efter midnatt och räknas som en körning', () => {
    const runs = groupRuns(rows)
    expect(runs).toHaveLength(1)
    expect(runs[0].date).toBe('2026-12-27')
    const s = trainStatus(pickRun(runs, {}, now('2026-12-28', '01:00')), null, { stations, codes, now: now('2026-12-28', '01:00') })
    expect(s.state).toBe('running')
    expect(s.date).toBe('2026-12-27')
    expect(s.next.name).toBe('Malmö C')
  })

  it('samma tågnummer hos två bolag: SJ väljs för min tur, avgångstiden avgör annars', () => {
    const other = run526().map((r) => ({ ...r, InformationOwner: 'Skånetrafiken', AdvertisedTimeAtLocation: r.AdvertisedTimeAtLocation.replace('T07', 'T15').replace('T08', 'T16').replace('T09', 'T17').replace('T11', 'T19') }))
    const runs = groupRuns([...run526(), ...other])
    expect(runs).toHaveLength(2)
    expect(pickRun(runs, { date: '2026-12-28', owner: 'SJ' }).owner).toBe('SJ')
    expect(pickRun(runs, { date: '2026-12-28', dep: '2026-12-28T15:08' }).owner).toBe('Skånetrafiken')
  })

  it('samma nummer två dagar: datumet avgör', () => {
    const runs = groupRuns([...run526('2026-12-27'), ...run526('2026-12-28')])
    expect(pickRun(runs, { date: '2026-12-27' }).date).toBe('2026-12-27')
  })
})

describe('position och klocka', () => {
  it('tåg med fel klocka: TimeStamp 27 s efter ModifiedTime → ModifiedTime används', () => {
    const p = positionInfo({ Position: { WGS84: 'POINT (13.19 55.70)' }, TimeStamp: '2026-12-28T06:30:27.000Z', ModifiedTime: '2026-12-28T06:30:00.000Z' }, stations, Date.parse('2026-12-28T06:31:00Z'))
    expect(p.at).toBe('2026-12-28T06:30:00.000Z')
    expect(p.clockSkewSeconds).toBe(27)
    expect(p.nearest.name).toBe('Lund C')
  })
  it('gammal position (över 10 min) räknas som saknad', () => {
    expect(positionInfo({ Position: { WGS84: 'POINT (13 55)' }, TimeStamp: '2026-12-28T06:00:00Z', ModifiedTime: '2026-12-28T06:00:00Z' }, stations, Date.parse('2026-12-28T06:20:00Z'))).toBeNull()
  })
})

describe('möjlig orsak', () => {
  const rows = run526('2026-12-28', {
    'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') }, 'Ankomst|Lu': { TimeAtLocation: at('2026-12-28', '07:20') },
    'Avgang|Lu': { TimeAtLocation: at('2026-12-28', '07:22') }, 'Ankomst|Hm': { TimeAtLocation: at('2026-12-28', '08:02') }
  })
  it('händelse på platsen där tåget tappade tid blir en möjlig orsak, med kodtext', () => {
    const ev = { EventId: 'e1', ReasonCode: 'ISA05', StartDateTime: '2026-12-28T06:40:00Z', EndDateTime: '1900-01-01T00:00:00', SelectedSection: [{ FromLocation: { Signature: 'Hm' } }] }
    const far = { EventId: 'e2', ReasonCode: 'ODJ01', StartDateTime: '2026-12-28T06:40:00Z', SelectedSection: [{ FromLocation: { Signature: 'Cst' } }] }
    const s = status(rows, now('2026-12-28', '08:03'), null, [ev, far])
    expect(s.delayMinutes).toBeGreaterThanOrEqual(10)
    expect(s.possibleReasons).toEqual([{ code: 'ISA05', text: 'Signalställverk, RBC eller linjeblockering', eventId: expect.any(String), place: 'Hm', placeName: 'Hässleholm C', at: '2026-12-28T06:40:00.000Z' }])
  })
  it('EndDateTime 1900-01-01 = okänd sluttid, händelsen räknas som pågående', () => {
    const ev = { EventId: 'e3', ReasonCode: 'XYZ', StartDateTime: '2026-12-28T05:00:00Z', EndDateTime: '1900-01-01T00:00:00', SelectedSection: [{ FromLocation: { Signature: 'Hm' } }] }
    const s = status(rows, now('2026-12-28', '08:03'), null, [ev])
    expect(s.possibleReasons[0]).toMatchObject({ code: 'XYZ', text: 'Okänd orsakskod' })
  })
  it('ingen möjlig orsak när tåget är i tid', () => {
    const ok = run526('2026-12-28', { 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') } })
    const ev = { EventId: 'e1', ReasonCode: 'ISA05', StartDateTime: '2026-12-28T06:05:00Z', SelectedSection: [{ FromLocation: { Signature: 'M' } }] }
    expect(status(ok, now('2026-12-28', '07:10'), null, [ev]).possibleReasons).toEqual([])
  })
})

describe('turen', () => {
  it('pågående tåg väljs, annars nästa, annars är turen klar', () => {
    expect(tourState([])).toEqual({ state: 'none', current: null })
    expect(tourState([{ status: { state: 'arrived' } }, { status: { state: 'running' } }, { status: { state: 'not_departed' } }])).toEqual({ state: 'active', current: 1 })
    expect(tourState([{ status: { state: 'arrived' } }, { status: { state: 'not_departed' } }])).toEqual({ state: 'active', current: 1 })
    expect(tourState([{ status: { state: 'arrived' } }, { status: { state: 'canceled' } }])).toEqual({ state: 'done', current: 1 })
    expect(tourState([{ status: null, error: 'not_found' }])).toEqual({ state: 'active', current: 0 })
  })
  it('min del av tåget får stationsnamn från tiderna, även när registrets koder skiljer sig', () => {
    const run = pickRun(groupRuns(run526()), {})
    expect(legEnds(run, { from: 'MC', to: 'LP', depLocal: '2026-12-28T07:08', arrLocal: '2026-12-28T09:56' }, stations))
      .toEqual({ fromSig: 'M', toSig: 'Lp', fromName: 'Malmö C', toName: 'Linköping C' })
    expect(legEnds(null, { from: 'DK.KH', to: 'MC' }, stations)).toMatchObject({ fromName: 'DK.KH', toName: 'MC' })
  })
})

describe('raster i turen', () => {
  const D = '2026-12-28'
  const seg = (type, s, e, extra = {}) => ({ type, s: toM(s), e: toM(e), day: D, ...extra })
  const toM = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3))
  // Upplägget från M1L526 i turregistret
  const plan = { segments: [
    seg('orderlasning', '06:26', '06:40'), seg('tag', '07:08', '09:56', { train: '526' }), seg('personalbyte', '09:56', '09:58'), seg('gangtid', '09:58', '10:05'),
    seg('betald_rast', '10:05', '10:58'), seg('gangtid', '10:58', '11:05'), seg('tag', '11:05', '13:53', { train: '527' }), seg('betald_rast', '14:00', '14:30')
  ] }
  it('rasten slutar när jag måste gå, och den efter sista tåget räknas inte', () => {
    expect(tourBreaks(plan)).toEqual([{ kind: 'rast', day: D, start: 605, leave: 658, prev: { train: '526', day: D }, next: { train: '527', day: D, dep: 665 } }])
    expect(tourBreaks(null)).toEqual([])
  })
  it('obetald tid och betald rast i följd blir en rast, bara disp heter disp', () => {
    const p = (a) => ({ segments: [seg('tag', '14:22', '15:08', { train: '542' }), ...a, seg('tag', '16:53', '17:46', { train: '533' })] })
    expect(tourBreaks(p([seg('obetalt', '15:14', '16:42'), seg('betald_rast', '16:42', '16:47')]))).toMatchObject([{ kind: 'rast', start: 914, leave: 1007 }])
    expect(tourBreaks(p([seg('disp', '15:14', '16:47')]))).toMatchObject([{ kind: 'disp' }])
    expect(tourBreaks(p([seg('disp', '15:14', '15:20')]))).toEqual([])
  })
  it('sen ankomst kortar rasten men flyttar inte tiden att gå', () => {
    const b = { start: '2026-12-28T09:05:00.000Z', leaveAt: '2026-12-28T09:58:00.000Z' }
    const leg = (arrival, delayMinutes = 0) => ({ toSig: 'Lp', status: { delayMinutes, stops: [], passedStops: [{ signature: 'Lp', arrival }] } })
    const planned = '2026-12-28T08:56:00.000Z'
    expect(breakTimes(b, leg({ planned, actual: '2026-12-28T09:08:00.000Z' }))).toEqual({ lateMinutes: 12, showFrom: '2026-12-28T09:08:00.000Z' })
    expect(breakTimes(b, leg({ planned, actual: '2026-12-28T08:54:00.000Z' }))).toEqual({ lateMinutes: 0, showFrom: '2026-12-28T08:54:00.000Z' })
    expect(breakTimes(b, leg({ planned, actual: null }, 4))).toEqual({ lateMinutes: 4, showFrom: '2026-12-28T09:09:00.000Z' })
    expect(breakTimes(b, undefined)).toEqual({ lateMinutes: 0, showFrom: b.start })
  })
  it('framme där min del slutar: nästa tåg blir aktuellt även om tåget kör vidare', () => {
    expect(tourState([{ done: true, status: { state: 'running' } }, { status: { state: 'not_departed' } }])).toEqual({ state: 'active', current: 1 })
    expect(tourState([{ done: true, status: { state: 'running' } }])).toEqual({ state: 'done', current: 0 })
  })
})

// ---- Hela funktionen med påhittad databas och påhittat Trafikverket ----
let tables, users, tvCalls, tvReply
const KEY = 'HEMLIG-TRV-NYCKEL-123'
let nextId = 1
function from(t) {
  const f = []; let op = 'select', values, one = false
  const cmp = (fn) => (k, v) => { f.push((r) => fn(r[k], v)); return q }
  const q = {
    select: () => q, order: () => q, limit: () => q,
    insert: (v) => { op = 'insert'; values = v; return q }, update: (v) => { op = 'update'; values = v; return q }, delete: () => { op = 'delete'; return q },
    eq: cmp((a, b) => a === b), is: cmp((a, b) => (a ?? null) === b), in: cmp((a, b) => b.includes(a)), gte: cmp((a, b) => a >= b), lte: cmp((a, b) => a != null && a <= b), lt: cmp((a, b) => a < b),
    maybeSingle: () => { one = true; return q },
    then: (ok) => {
      const all = tables[t] || (tables[t] = [])
      if (op === 'insert') { const row = { id: `id${nextId++}`, attempts: 0, used_at: null, last_seen_at: null, ...values }; all.push(row); return ok({ data: row, error: null }) }
      const rows = all.filter((r) => f.every((x) => x(r)))
      if (op === 'update') rows.forEach((r) => Object.assign(r, values))
      if (op === 'delete') tables[t] = all.filter((r) => !rows.includes(r))
      return ok({ data: one ? rows[0] ?? null : structuredClone(rows), error: null })
    }
  }
  return q
}
vi.mock('npm:@supabase/supabase-js@2.119.0', () => ({ createClient: () => ({ from, auth: { getUser: async (tok) => ({ data: { user: users[tok] || null } }) } }) }))
let handler
vi.stubGlobal('Deno', { env: { get: (k) => ({ TRAFIKVERKET_API_KEY: KEY, SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'x' })[k] }, serve: (h) => { handler = h } })
await import('../supabase/functions/min-tur/index.ts')

const call = async (body, headers = {}) => {
  const r = await handler(new Request('http://x', { method: 'POST', headers, body: JSON.stringify(body) }))
  const text = await r.text()
  return { status: r.status, body: JSON.parse(text), text }
}
const web = (who = 'erik') => ({ authorization: `Bearer ${who}` })

describe('funktionen min-tur', () => {
  let realFetch
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-28T06:45:00Z')) // 07:45 svensk tid
    vi.spyOn(console, 'error').mockImplementation(() => {})
    users = { erik: { id: 'u-erik' }, anna: { id: 'u-anna' } }
    tables = {
      app_secrets: [{ name: 'cron_secret', value: 'peppar' }],
      members: [{ id: 'm-erik', household_id: 'h', user_id: 'u-erik' }, { id: 'm-anna', household_id: 'h', user_id: 'u-anna' }],
      tour_registers: [{ member_id: 'm-erik', month: '2026-12', tours: [{ name: 'M1L526', dag: 1, days: [28], segments: [{ type: 'tag', s: 428, e: 596, train: '526', from: 'MC', to: 'LP' }, { type: 'tag', s: 620, e: 660, train: '81053', from: 'MC', to: 'DK.KH' }] }] }],
      // Anna (samma hushåll) har ett eget pass. Det ska aldrig komma med i Eriks tur.
      events: [
        { title: 'M1L526', starts_at: '2026-12-28T05:26:00Z', ends_at: '2026-12-28T14:06:00Z', all_day: false, member_id: 'm-erik' },
        { title: 'Annas pass', starts_at: '2026-12-28T05:00:00Z', ends_at: '2026-12-28T14:00:00Z', all_day: false, member_id: 'm-anna' }
      ],
      watch_devices: [], watch_pair_codes: []
    }
    tvCalls = []
    tvReply = () => ({ status: 200, body: { RESPONSE: { RESULT: [{ TrainAnnouncement: run526('2026-12-28', { 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:10') } }) }, { TrainPosition: [] }, { RailwayEvent: [] }] } } })
    realFetch = globalThis.fetch
    globalThis.fetch = vi.fn(async (url, init) => {
      tvCalls.push(String(init.body))
      // Stationer och orsakskoder hämtas för sig (och cachas ett dygn)
      if (String(init.body).includes('"TrainStation"')) return new Response(JSON.stringify({ RESPONSE: { RESULT: [{ TrainStation: Object.entries(stations).map(([sig, s]) => ({ LocationSignature: sig, AdvertisedLocationName: s.name, Geometry: { WGS84: `POINT (${s.lon} ${s.lat})` } })) }, { ReasonCode: [{ Code: 'ISA05', Level3Description: codes.ISA05 }] }] } }))
      const { status, body } = tvReply(String(init.body))
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    })
  })
  afterEach(() => { globalThis.fetch = realFetch; vi.useRealTimers() })

  it('kräver inloggning eller kopplad klocka', async () => {
    expect((await call({ action: 'mine' })).status).toBe(401)
    expect((await call({ action: 'mine' }, { 'x-watch-token': 'påhittad' })).status).toBe(401)
    expect((await call({ action: 'train', train: '526' }, web('okänd'))).status).toBe(401)
  })

  it('min tur: bara mina egna pass och tåg, aldrig någon annans i hushållet', async () => {
    const r = await call({ action: 'mine' }, web('erik'))
    expect(r.status).toBe(200)
    expect(r.body.tours).toEqual(['M1L526'])
    // 81053 (tjänstetåg till Köpenhamn) hoppas över
    expect(r.body.trains.map((t) => t.train)).toEqual(['526'])
    expect(r.body.state).toBe('active')
    expect(r.body.trains[0]).toMatchObject({ source: 'turregister', fromName: 'Malmö C', toName: 'Linköping C', dep: '2026-12-28T06:08:00.000Z' })
    expect(r.body.trains[0].status.state).toBe('running')
    const anna = await call({ action: 'mine' }, web('anna'))
    expect(anna.body.tours).toEqual(['Annas pass'])
    expect(anna.body.trains).toEqual([])
  })

  it('ingen tur i dag', async () => {
    vi.setSystemTime(new Date('2026-12-29T09:00:00Z'))
    const r = await call({ action: 'mine' }, web('erik'))
    expect(r.body).toMatchObject({ state: 'none', trains: [], tours: [] })
  })

  it('ett tåg cachas i 15 sekunder', async () => {
    vi.setSystemTime(new Date('2026-12-28T07:00:00Z'))
    await call({ action: 'train', train: '526' }, web())
    const n = tvCalls.length
    vi.setSystemTime(new Date('2026-12-28T07:00:10Z'))
    await call({ action: 'train', train: '526' }, web())
    expect(tvCalls.length).toBe(n)
    vi.setSystemTime(new Date('2026-12-28T07:00:20Z'))
    await call({ action: 'train', train: '526' }, web())
    expect(tvCalls.length).toBe(n + 2)   // tåget + den tekniska tiden (egen fråga)
  })

  it('okänt tågnummer ger 404, och tågnummer med annat än siffror ger 400', async () => {
    vi.setSystemTime(new Date('2026-12-28T08:00:00Z'))
    tvReply = () => ({ status: 200, body: { RESPONSE: { RESULT: [{ TrainAnnouncement: [] }, { TrainPosition: [] }] } } })
    const r = await call({ action: 'train', train: '12345' }, web())
    expect(r.status).toBe(404)
    expect(r.body.error).toBe('not_found')
    expect((await call({ action: 'train', train: '52 6' }, web())).status).toBe(400)
    expect((await call({ action: 'train', train: '526"/><X' }, web())).status).toBe(400)
  })

  it('fel från Trafikverket ger 502 med förklaring, utan nyckeln', async () => {
    vi.setSystemTime(new Date('2026-12-28T09:00:00Z'))
    tvReply = () => ({ status: 200, body: { RESPONSE: { RESULT: [{ ERROR: { SOURCE: 'x', MESSAGE: 'Invalid query' } }] } } })
    const r = await call({ action: 'train', train: '777' }, web())
    expect(r.status).toBe(502)
    expect(r.body.message).toContain('Invalid query')
    tvReply = () => ({ status: 401, body: 'Unauthorized' })
    vi.setSystemTime(new Date('2026-12-28T09:01:00Z'))
    const r2 = await call({ action: 'train', train: '778' }, web())
    expect(r2.status).toBe(502)
    expect(r2.text).not.toContain(KEY)
  })

  it('nyckeln skickas bara till Trafikverket, aldrig i svaren', async () => {
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z'))
    const r = await call({ action: 'mine' }, web())
    expect(r.text).not.toContain(KEY)
    expect(tvCalls.some((b) => b.includes(KEY))).toBe(true)
  })

  it('koppla klocka: kod på webben → token på klockan → klockan läser min tur → borttagen klocka kommer inte åt något', async () => {
    vi.setSystemTime(new Date('2026-12-28T11:00:00Z'))
    expect((await call({ action: 'pair_start' })).status).toBe(401)
    const start = await call({ action: 'pair_start' }, web())
    expect(start.body.code).toMatch(/^\d{6}$/)
    // Bara en hash av koden sparas
    expect(JSON.stringify(tables.watch_pair_codes)).not.toContain(start.body.code)
    const claim = await call({ action: 'pair_claim', code: start.body.code, name: 'Magnus klocka' })
    expect(claim.status).toBe(200)
    const token = claim.body.token
    expect(token.length).toBeGreaterThan(30)
    expect(JSON.stringify(tables.watch_devices)).not.toContain(token)
    // Koden gäller en gång
    expect((await call({ action: 'pair_claim', code: start.body.code })).status).toBe(400)
    // Klockan får läsa min tur, men inte skapa nya koder
    const mine = await call({ action: 'mine' }, { 'x-watch-token': token })
    expect(mine.status).toBe(200)
    expect(mine.body.tours).toEqual(['M1L526'])
    expect((await call({ action: 'pair_start' }, { 'x-watch-token': token })).status).toBe(403)
    // Ta bort klockan på webben (det görs direkt i databasen med behörighetsregler)
    tables.watch_devices = []
    expect((await call({ action: 'mine' }, { 'x-watch-token': token })).status).toBe(401)
    expect((await call({ action: 'train', train: '526' }, { 'x-watch-token': token })).status).toBe(401)
  })

  it('klockan talar om vilka notiser den har lagt själv, och får inga påminnelser för det som redan är skickat', async () => {
    vi.setSystemTime(new Date('2026-12-28T07:30:00Z'))
    const start = await call({ action: 'pair_start' }, web())
    const w = { 'x-watch-token': (await call({ action: 'pair_claim', code: start.body.code })).body.token }
    const stops = async () => (await call({ action: 'mine' }, w)).body.trains[0].status.stops.filter((s) => s.reminder)
    const [first, ...rest] = await stops()
    expect(first.reminder.key).toMatch(/^stop\|526\|2026-12-28\|/)
    tables.watch_devices[0].push_state = { sent: { x: 1 } }
    expect((await call({ action: 'armed', stops: { [first.reminder.key]: first.reminder.eta, skräp: 'x' } }, w)).body).toEqual({ ok: true })
    expect(tables.watch_devices[0].push_state).toEqual({ sent: { x: 1 }, armed: { [first.reminder.key]: Date.parse(first.reminder.eta) } })
    expect((await call({ action: 'armed', stops: {} }, web())).status).toBe(403)
    tables.watch_devices[0].push_state = { sent: { [first.reminder.key]: { n: 1 } } }
    expect((await stops()).map((s) => s.reminder.key)).toEqual(rest.map((s) => s.reminder.key))
  })

  it('koden slutar gälla efter 5 minuter och efter 5 fel försök', async () => {
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'))
    const a = await call({ action: 'pair_start' }, web())
    vi.setSystemTime(new Date('2026-12-28T12:05:01Z'))
    expect((await call({ action: 'pair_claim', code: a.body.code })).status).toBe(400)

    const b = await call({ action: 'pair_start' }, web())
    const wrong = String((Number(b.body.code) + 1) % 1e6).padStart(6, '0')
    for (let i = 0; i < 5; i++) expect((await call({ action: 'pair_claim', code: wrong })).status).toBe(400)
    expect((await call({ action: 'pair_claim', code: b.body.code })).status).toBe(400)
  })

  it('en ny kod gör att den gamla slutar gälla', async () => {
    vi.setSystemTime(new Date('2026-12-28T13:00:00Z'))
    const a = await call({ action: 'pair_start' }, web())
    const b = await call({ action: 'pair_start' }, web())
    if (a.body.code !== b.body.code) expect((await call({ action: 'pair_claim', code: a.body.code })).status).toBe(400)
    expect((await call({ action: 'pair_claim', code: b.body.code })).status).toBe(200)
  })
})

// Lund och Södertälje: bara den ena raden är annonserad, den andra ligger bland driftplatserna
describe('endast på- eller avstigande', () => {
  const silent = { Advertised: false }
  const d = '2026-12-28'
  const left = { TimeAtLocation: at(d, '07:08') }

  it('Lund norrut är nästa uppehåll, endast påstigande, med ankomsttid', () => {
    const s = status(run526(d, { 'Avgang|M': left, 'Ankomst|Lu': silent }), now(d, '07:12'))
    expect(s.next).toMatchObject({ name: 'Lund C', kind: 'arrival', exchange: 'boarding' })
    expect(s.next.arrival.planned).toBe(new Date(at(d, '07:20')).toISOString())
    expect(s.stops.find((x) => x.name === 'Hässleholm C').exchange).toBeUndefined()
  })

  it('från Danmark är båda annonserade i Lund: ingen text', () => {
    expect(status(run526(d, { 'Avgang|M': left }), now(d, '07:12')).next.exchange).toBeUndefined()
  })

  it('står i Lund när den tysta ankomsten är rapporterad', () => {
    const s = status(run526(d, { 'Avgang|M': left, 'Ankomst|Lu': { ...silent, TimeAtLocation: at(d, '07:20') } }), now(d, '07:21'))
    expect(s.state).toBe('at_station')
    expect(s.here).toMatchObject({ name: 'Lund C', exchange: 'boarding' })
    expect(s.next.name).toBe('Hässleholm C')
  })

  it('utan ankomstrad alls (så ser det ut före avgång) visas Lund ändå, med ungefärlig ankomst', () => {
    const rows = run526(d, { 'Avgang|M': left }).filter((r) => !(r.LocationSignature === 'Lu' && r.ActivityType === 'Ankomst'))
    expect(status(rows, now(d, '07:12')).next).toMatchObject({ name: 'Lund C', arrival: { planned: new Date(at(d, '07:21')).toISOString() }, exchange: 'boarding' })
  })

  it('endast avstigande när bara ankomsten är annonserad, men aldrig på första eller sista stationen', () => {
    const s = status(run526(d, { 'Avgang|Lp': silent }), now(d, '06:50'))
    expect(s.stops.map((x) => x.exchange ?? null)).toEqual([null, null, null, null, 'alighting', null])
    expect(s.stops.find((x) => x.name === 'Linköping C').departure).not.toBeNull()
  })

  it('en driftplats som bara passeras blir inget uppehåll', () => {
    const rows = [...run526(d, { 'Avgang|M': left }), { ...run526(d)[0], LocationSignature: 'Mlb', Advertised: false, AdvertisedTimeAtLocation: at(d, '07:44') }]
    expect(status(rows, now(d, '07:12')).stops.some((x) => x.signature === 'Mlb')).toBe(false)
  })
})

describe('störningar på vägen', () => {
  const d = '2026-12-28'
  const signal = (extra = {}, impact = {}) => ({
    OperativeEventId: 'O1', EventState: 1, EventType: { Description: 'Signal', EventTypeCode: '30' }, StartDateTime: at(d, '06:30'),
    EventSection: [{ FromLocation: { Signature: 'Av' } }],
    TrafficImpact: [{ EndDateTime: at(d, '10:00'), PublicMessage: { Header: 'Signalfel i Alvesta', Description: 'Tågen går i låg fart.' }, ...impact }], ...extra
  })
  const run = (extra) => pickRun(groupRuns(run526(d, extra)), {}, now(d, '07:12'))
  const ahead = (e, { hm = '07:12', delay = 0, extra = { 'Avgang|M': { TimeAtLocation: at(d, '07:08') } }, ...ctx } = {}) => disruptionsAhead(run(extra), delay, { stations, operative: [e], events: [], now: now(d, hm), ...ctx })

  it('signalfel i Alvesta varnar redan i Malmö, med tid då tåget är där', () => {
    expect(ahead(signal(), { delay: 5 })).toEqual([{ id: 'O1', major: true, title: 'Signalfel i Alvesta', text: 'Tågen går i låg fart.', place: 'Alvesta', eta: new Date(at(d, '08:45')).toISOString(), until: new Date(at(d, '10:00')).toISOString() }])
  })
  it('syns i hela svaret och ger en notis med egen nyckel', async () => {
    const { pushAlerts } = await import('../supabase/functions/min-tur/push.js')
    const r = run({ 'Avgang|M': { TimeAtLocation: at(d, '07:08') } })
    const s = trainStatus(r, null, { stations, codes, operative: [signal()], now: now(d, '07:10') })
    const a = pushAlerts(r, s, { now: now(d, '07:10') }).alerts.filter((x) => x.kind === 'disruption')
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ key: 'event|526|2026-12-28|O1', title: 'Signalfel i Alvesta', body: 'Tåg 526 når Alvesta 08:40 · väntas klart 10:00' })
  })
  it('inte när den är över, avslutad, banarbete, bakom tåget eller efter min del', () => {
    expect(ahead(signal({}, { EndDateTime: at(d, '08:00') }))).toEqual([])
    expect(ahead(signal({ EventState: 0 }))).toEqual([])
    expect(ahead(signal({ EventType: { EventTypeCode: '16' } }))).toEqual([])
    expect(ahead(signal({ StartDateTime: at(d, '09:00') }))).toEqual([])
    expect(ahead(signal(), { toSig: 'Hm' })).toEqual([])
    expect(ahead(signal({ EventSection: [{ FromLocation: { Signature: 'M' } }] }), { extra: { 'Avgang|M': { TimeAtLocation: at(d, '07:08') }, 'Ankomst|Lu': { TimeAtLocation: at(d, '07:20') } }, hm: '07:21' })).toEqual([])
  })
  it('utan meddelande till resenärer visas den, men räknas inte som större', () => {
    expect(ahead(signal({}, { PublicMessage: undefined }))[0]).toMatchObject({ major: false, title: 'Signal' })
    expect(ahead(signal({ EventType: { EventTypeCode: '62' } }, { PublicMessage: undefined }))).toEqual([])
  })
  it('en sträcka gäller bara om tåget kör på den', () => {
    expect(ahead(signal({ EventSection: [{ FromLocation: { Signature: 'Av' }, ToLocation: { Signature: 'Kac' } }] }))).toEqual([])
    expect(ahead(signal({ EventSection: [{ FromLocation: { Signature: 'Hm' }, ToLocation: { Signature: 'Av' } }] }))[0]).toMatchObject({ place: 'Hässleholm C–Alvesta', eta: new Date(at(d, '07:50')).toISOString() })
  })

  const y = '2026-12-27'
  const pass = (train, sig, hm, adv = false) => ({ AdvertisedTrainIdent: train, Advertised: adv, ScheduledDepartureDateTime: `${y}T00:00:00.000+01:00`, LocationSignature: sig, AdvertisedTimeAtLocation: at(y, hm) })
  it('driftplatser mellan uppehållen hittas från gårdagens tåg', () => {
    const r = run()
    const { route, missing } = routeFrom(routeStops(r), [pass('526', 'Lu', '07:22', true), pass('526', 'Mlb', '07:44'), pass('526', 'Hm', '07:50', true)])
    expect(route.map((p) => p.sig)).toEqual(['M', 'Lu', 'Mlb', 'Hm', 'Av', 'Lp', 'Cst'])
    expect(route[2].min - route[1].min).toBe(24)   // 07:20 → 07:44
    expect(missing).toEqual([['M', 'Lu'], ['Hm', 'Av'], ['Av', 'Lp'], ['Lp', 'Cst']])
    const e = signal({ EventSection: [{ FromLocation: { Signature: 'Mlb' } }] })
    expect(ahead(e)).toEqual([])
    expect(ahead(e, { route })[0].eta).toBe(new Date(at(d, '07:44')).toISOString())
  })
  it('gick tåget inte i går används det snabbaste tåget mellan samma uppehåll', () => {
    const rows = [pass('1', 'Hm', '08:00', true), pass('1', 'Av', '09:00', true), pass('2', 'Hm', '10:00', true), pass('2', 'Av', '10:40', true), pass('3', 'Av', '07:00', true), pass('3', 'Hm', '07:30', true)]
    expect(sisterTrains([['Hm', 'Av']], rows)).toEqual(['2'])
  })
})

describe('vilket tåg en händelse beror på (1409)', () => {
  const run = { train: '1073', rows: [{ OperationalTrainNumber: '11073' }] }
  const s = { possibleReasons: [{ eventId: 'a' }, { eventId: 'b' }, { eventId: 'c' }] }
  it('OTN pekar ut det egna tåget först, annars ett annat tåg', () => {
    expect(nameCauses(s, run, { b: { otn: '11073', train: '1073' }, c: { otn: '41902', train: null } }).possibleReasons)
      .toEqual([{ eventId: 'b', own: true }, { eventId: 'a' }, { eventId: 'c', train: '41902' }])
  })
  it('svarar inte 1409 är listan oförändrad', () => {
    expect(nameCauses(s, run, { a: null }).possibleReasons).toEqual(s.possibleReasons)
  })
})

// Påhittade stationer och sidor. Den riktiga listan ligger bara i databasen.
describe('avstigningssida', () => {
  const sides = { X: [['1 3a', { A: 'H', B: 'V' }], ['2', { A: 'V', B: 'H' }], ['9', { A: 'B', B: 'B' }]], End: [['1', { '*': 'H' }]], Hm: [['3', { Lu: 'V', Av: 'H' }]] }
  it('beror på spår och varifrån tåget kommer', () => {
    expect(platformSide(sides, 'X', '1', ['A', 'X', 'B'])).toBe('H')
    expect(platformSide(sides, 'X', '1', ['B', 'X', 'A'])).toBe('V')
    expect(platformSide(sides, 'X', '3A', ['Q', 'A', 'P', 'X'])).toBe('H')
    expect(platformSide(sides, 'X', '9', ['A', 'X', 'B'])).toBe('B')
    expect(platformSide(sides, 'End', '1', ['Q', 'End'])).toBe('H')
  })
  it('ingen sida när det är osäkert', () => {
    expect(platformSide(sides, 'X', '4', ['A', 'X', 'B'])).toBeNull()
    expect(platformSide(sides, 'X', null, ['A', 'X', 'B'])).toBeNull()
    expect(platformSide(sides, 'X', '1', ['Q', 'X', 'B'])).toBeNull()
    expect(platformSide(sides, 'X', '1', ['A', 'B', 'X'])).toBeNull()
    expect(platformSide(sides, 'Y', '1', ['A', 'Y'])).toBeNull()
    expect(platformSide(undefined, 'X', '1', ['A', 'X'])).toBeNull()
  })
  it('följer med på uppehållet och byter med spåret', () => {
    const go = (track) => trainStatus(pickRun(groupRuns(run526('2026-12-28', { 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') }, 'Ankomst|Hm': { TrackAtLocation: track } }))), null, { stations, codes, sides, now: now('2026-12-28', '07:12') })
    expect(go('3').stops.find((x) => x.signature === 'Hm').side).toBe('V')
    expect(go('5').stops.find((x) => x.signature === 'Hm').side).toBeUndefined()
  })
})

// Påhittade längder. SJ:s riktiga register ligger bara i databasen.
describe('kort plattform', () => {
  const lengths = { X: { 1: 312, '3a': 150, 2: { A: 280, B: 357 } }, Hm: { 3: 120 }, Lp: { 1: 0 } }
  it('plattformens längd efter spår och varifrån tåget kommer', () => {
    expect(platformLength(lengths, 'X', '1', ['A', 'X'])).toBe(312)
    expect(platformLength(lengths, 'X', '3A', ['A', 'X'])).toBe(150)
    expect(platformLength(lengths, 'X', '2', ['A', 'Q', 'X', 'B'])).toBe(280)
    expect(platformLength(lengths, 'X', '2', ['B', 'X', 'A'])).toBe(357)
    expect(platformLength(lengths, 'X', '2', ['Q', 'X', 'A'])).toBeNull()
    expect(platformLength(lengths, 'X', '9', ['A', 'X'])).toBeNull()
    expect(platformLength(lengths, 'Lp', '1', ['A', 'Lp'])).toBeNull()
    expect(platformLength(undefined, 'X', '1', ['A', 'X'])).toBeNull()
  })
  it('X2-tågets längd från vagnsordningen, annars okänd', () => {
    expect(trainLength('7-6-5-4-3-1')).toBe(164)
    expect(trainLength('1-3-4-5-6-7')).toBe(164)
    expect(trainLength('6-5-4-3-1')).toBe(139)
    expect(trainLength('7-6-5-4-3-1-17-16-15-14-13-11')).toBe(329)
    expect(trainLength('Lok-9-8-7-6-5-4-3-2')).toBeNull()
    expect(trainLength('4-3-2-1')).toBe(105)          // X55, tåg 491
    expect(trainLength('7-6-5-4-3-2-1')).toBe(189)    // X2 med vagn 2, tåg 548
    expect(trainLength('1-2-3-4')).toBe(105)
    expect(trainLength('4-3-2-1-14-13-12-11')).toBe(210)
    expect(trainLength('3-2-1')).toBeNull()
    expect(trainLength('7-6-5-4-3-1-4-3-2-1')).toBeNull()   // samma vagnnummer två gånger
    expect(trainLength('7-6-5')).toBeNull()
    expect(trainLength(null)).toBeNull()
  })
  it('varnar bara när tåget är längre och båda längderna är kända', () => {
    const comp = { TrainComposition: [{ Code: 'TNA001', Description: 'Vagnsordning 7-6-5-4-3-1-17-16-15-14-13-11' }] }
    const go = (extra) => trainStatus(pickRun(groupRuns(run526('2026-12-28', { 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08') }, 'Ankomst|Hm': { TrackAtLocation: '3' }, 'Ankomst|Cst': { TrackAtLocation: '9' }, ...extra }))), null, { stations, codes, lengths: { ...lengths, Cst: { 9: 400 } }, now: now('2026-12-28', '07:12') })
    const long = go({ 'Avgang|M': { TimeAtLocation: at('2026-12-28', '07:08'), ...comp } })
    expect(long.stops.find((x) => x.signature === 'Hm').platform).toEqual({ length: 120, train: 329, short: true })
    expect(long.stops.find((x) => x.signature === 'Cst').platform).toEqual({ length: 400, train: 329, short: false })
    expect(long.stops.find((x) => x.signature === 'Lu').platform).toBeUndefined()
    const unknown = go({})
    expect(unknown.stops.find((x) => x.signature === 'Hm').platform).toEqual({ length: 120, train: null, short: false })
  })
})

describe('carOrder', () => {
  const row = (d, code = 'TNA001') => ({ TrainComposition: [{ Code: 'TNA022', Description: 'Långt tåg.' }, { Code: code, Description: d }] })
  it('plockar vagnsordningen, främsta vagnen först', () => {
    expect(carOrder(row('Vagnsordning 7-6-5-4-3-1'))).toBe('7-6-5-4-3-1')
    expect(carOrder(row('Vagnsordning Lok-9-8-7-6-5-4-3-2'))).toBe('Lok-9-8-7-6-5-4-3-2')
    expect(carOrder(row('Vagnsordning Lok,15,14,Krog,11,10'))).toBe('Lok-15-14-Krog-11-10')
  })
  it('ger null utan vagnsordning', () => {
    expect(carOrder(null)).toBe(null)
    expect(carOrder({})).toBe(null)
    expect(carOrder(row('Bakre delen går till Hyllie.', 'TNA028'))).toBe(null)
  })
  it('följt tåg får vagnsordning och längd från nästa avgång', () => {
    const rows = run526().map((r, i) => (r.ActivityType === 'Avgang' && !r.TimeAtLocation ? { ...r, TrainComposition: row('Vagnsordning 7-6-5-4-3-1').TrainComposition } : r))
    const s = trainStatus(pickRun(groupRuns(rows), {}), null, { stations, now: Date.parse('2026-12-28T05:00:00Z') })
    expect(s.carOrder).toBe('7-6-5-4-3-1')
    expect(s.length).toBe(164)
    const none = trainStatus(pickRun(groupRuns(run526()), {}), null, { stations, now: Date.parse('2026-12-28T05:00:00Z') })
    expect(none.carOrder).toBeUndefined()
    expect(none.length).toBeUndefined()
  })
})
