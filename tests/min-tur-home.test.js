// Köksskärmens läge för den som kör tåg (supabase/functions/min-tur/home.js). Påhittade svar i samma form som action mine.
import { describe, it, expect } from 'vitest'
import { homeDay, tourSpan, legDelay } from '../supabase/functions/min-tur/home.js'

const D = '2027-01-04'
const t = (hm) => `${D}T${hm}:00.000+01:00`
const ms = (hm) => Date.parse(t(hm))
const span = { start: t('06:00'), end: t('15:10') }

// Tåg 536 Malmö → Hässleholm (06:40–07:50), rast, sedan 543 Hässleholm → Malmö (09:10–10:05), sist 1073 Malmö → Lund (14:30–14:45)
function leg(train, from, to, dep, arr, status = {}, extra = {}) {
  const stops = [
    { signature: from, name: from, departure: { planned: t(dep) }, arrival: null },
    { signature: to, name: to, arrival: { planned: t(arr) }, departure: null, track: '3' }
  ]
  return {
    train, date: D, fromSig: from, toSig: to, fromName: from, toName: to, dep: t(dep), arr: t(arr),
    status: { state: 'not_departed', delayMinutes: 0, speed: null, where: null, next: null, stops, passedStops: [], disruptions: [], ...status }, done: false, ...extra
  }
}
const arrived = (l, actual) => {
  l.status.state = 'arrived'; l.done = true
  l.status.passedStops = l.status.stops.map((s) => (s.arrival ? { ...s, arrival: { ...s.arrival, actual: t(actual) } } : { ...s, departure: { ...s.departure, actual: s.departure.planned } }))
  l.status.stops = []
  return l
}
const day = () => [leg('536', 'Malmö C', 'Hässleholm C', '06:40', '07:50'), leg('543', 'Hässleholm C', 'Malmö C', '09:10', '10:05'), leg('1073', 'Malmö C', 'Lund C', '14:30', '14:45')]
const brk = (extra = {}) => ({ kind: 'rast', start: t('07:50'), leaveAt: t('09:00'), next: `543|${D}`, nextTrain: '543', nextDep: t('09:10'), lateMinutes: 0, showFrom: t('07:50'), ...extra })

describe('köksskärmen: hur dagen ligger till', () => {
  it('ingen tur i dag: off', () => {
    expect(homeDay({ trains: [], breaks: [] }, null, ms('10:00')).state).toBe('off')
  })

  it('före turen: när den börjar och första tåget', () => {
    const s = homeDay({ trains: day(), breaks: [] }, span, ms('05:30'))
    expect(s.state).toBe('before')
    expect(s.next.train).toBe('536')
    expect(s.homeAt).toBe(new Date(t('15:10')).toISOString())
  })

  it('kör: tåg, plats, nästa uppehåll och hur långt det har kommit', () => {
    const legs = day()
    Object.assign(legs[0].status, { state: 'running', delayMinutes: 4, speed: 160, where: { kind: 'near', name: 'Lund C' }, next: { name: 'Hässleholm C', arrival: { planned: t('07:50'), estimated: t('07:54') } } })
    legs[0].status.stops[1].arrival.estimated = t('07:54')
    legs[0].status.passedStops = [{ ...legs[0].status.stops[0], departure: { planned: t('06:40'), actual: t('06:44') } }]
    legs[0].status.stops = [legs[0].status.stops[1]]
    const s = homeDay({ trains: legs, breaks: [brk()] }, span, ms('07:19'))
    expect(s.state).toBe('driving')
    expect(s.train).toMatchObject({ train: '536', to: 'Hässleholm C', delayMinutes: 4, track: '3' })
    expect(s.train.eta).toBe(new Date(t('07:54')).toISOString())
    expect(s.progress).toBeCloseTo(0.5, 1)
    expect(s.place).toBe('Lund C')
    // Bara sista tåget flyttar hemkomsten
    expect(s.lateMinutes).toBe(0)
  })

  it('står still mellan stationer: stopped', () => {
    const legs = day()
    Object.assign(legs[0].status, { state: 'running', delayMinutes: 12, speed: 0, where: { kind: 'near', name: 'Stehag' } })
    const s = homeDay({ trains: legs, breaks: [] }, span, ms('07:30'))
    expect(s.state).toBe('stopped')
    expect(s.place).toBe('Stehag')
    expect(s.train.delayMinutes).toBe(12)
  })

  it('står vid en station på vägen: kör fortfarande', () => {
    const legs = day()
    Object.assign(legs[0].status, { state: 'at_station', speed: 0, where: { kind: 'at', name: 'Lund C' } })
    expect(homeDay({ trains: legs, breaks: [] }, span, ms('07:00')).state).toBe('driving')
  })

  it('rast: kortare när jag kom in sent, längre när nästa tåg är sent', () => {
    const legs = day()
    arrived(legs[0], '08:02')
    legs[1].status.delayMinutes = 15
    const s = homeDay({ trains: legs, breaks: [brk({ lateMinutes: 12, showFrom: t('08:02') })] }, span, ms('08:30'))
    expect(s.state).toBe('break')
    expect(s.place).toBe('Hässleholm C')
    expect(s.break).toMatchObject({ plannedMinutes: 70, shorterBy: 12, longerBy: 15 })
    expect(s.break.until).toBe(new Date(t('09:15')).toISOString())
    expect(s.next.train).toBe('543')
  })

  it('mellan tåg utan rast: väntar', () => {
    const legs = day()
    arrived(legs[0], '07:50'); arrived(legs[1], '10:05')
    const s = homeDay({ trains: legs, breaks: [] }, span, ms('12:00'))
    expect(s.state).toBe('waiting')
    expect(s.next.train).toBe('1073')
    expect(s.place).toBe('Malmö C')
  })

  it('sista tåget sent: hemkomsten flyttas lika mycket', () => {
    const legs = day()
    arrived(legs[0], '07:50'); arrived(legs[1], '10:05')
    Object.assign(legs[2].status, { state: 'running', delayMinutes: 20 })
    const s = homeDay({ trains: legs, breaks: [] }, span, ms('14:50'))
    expect(s.lateMinutes).toBe(20)
    expect(s.homeAt).toBe(new Date(t('15:30')).toISOString())
  })

  it('alla tåg framme men turen inte slut: finishing, sedan done', () => {
    const legs = day()
    arrived(legs[0], '07:50'); arrived(legs[1], '10:05'); arrived(legs[2], '14:55')
    const a = homeDay({ trains: legs, breaks: [] }, span, ms('15:00'))
    expect(a.state).toBe('finishing')
    expect(a.lateMinutes).toBe(10)
    expect(homeDay({ trains: legs, breaks: [] }, span, ms('15:30')).state).toBe('done')
  })

  it('inställt tåg räknas inte, men visas', () => {
    const legs = day()
    legs[2].status.state = 'canceled'
    arrived(legs[0], '07:50'); arrived(legs[1], '10:05')
    const s = homeDay({ trains: legs, breaks: [] }, span, ms('12:00'))
    expect(s.canceled).toEqual(['1073'])
    expect(s.state).toBe('finishing')
  })

  it('legDelay: verklig ankomst går före prognos', () => {
    const l = arrived(day()[0], '07:47')
    expect(legDelay(l)).toBe(-3)
  })
})

describe('turens start och slut', () => {
  const localDay = (d) => d.toISOString().slice(0, 10)
  it('tidigaste start och senaste slut för dagen', () => {
    const s = tourSpan([
      { title: '538', starts_at: '2027-01-04T05:00:00Z', ends_at: '2027-01-04T09:00:00Z' },
      { title: '540', starts_at: '2027-01-04T10:00:00Z', ends_at: '2027-01-04T14:10:00Z' },
      { title: 'Igår', starts_at: '2027-01-03T05:00:00Z', ends_at: '2027-01-03T09:00:00Z' }
    ], '2027-01-04', localDay)
    expect(s).toEqual({ start: '2027-01-04T05:00:00Z', end: '2027-01-04T14:10:00Z', titles: ['538', '540'] })
  })
  it('ingen tur: null', () => {
    expect(tourSpan([], '2027-01-04', localDay)).toBeNull()
  })
})
