// SJ:s turregister: kopplar ett jobbpass i kalendern (t.ex. "M1L524") till turen i månadens register,
// med tåg, raster, kvartstid och obetald tid. Samma fil används av servern (supabase/functions/train-times).
// Allt räknas på dagsträngar ('YYYY-MM-DD') och minuter efter midnatt, så att det blir samma resultat
// oavsett tidszon på maskinen.
//
// reg = { month: 'YYYY-MM', tours: [{ name: 'M1L548', dag: 1 | 2, days: [1, 2, …], segments: [{ type, s, e, train?, from?, to? }] }] }
// s och e är minuter efter midnatt den dagen (e kan vara 1440). type är bl.a. 'tag', 'betald_rast', 'kvartstid', 'obetalt', 'disp'.

// Kalendern kan ha en annan bokstav på slutet än registret (M1L021E i kalendern = M1L021I i registret)
export const baseTour = (n) => String(n || '').trim().toUpperCase().replace(/\s+/g, '').replace(/(\d)[A-Z]$/, '$1')

const pad = (n) => String(n).padStart(2, '0')
const addDays = (dayStr, n) => { const d = new Date(dayStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const hhmm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`

// Turens variant för en viss dag. regs = { 'YYYY-MM': reg }. Varianter med exakt samma namn går före en med annan slutbokstav.
// start = kalenderns starttid i minuter (dag 1). Kalendern gäller: börjar dagens variant en annan tid tas
// en variant av samma tur från en annan dag i månaden som börjar just då (t.ex. storhelg i registret men vanlig tur i schemat).
/** @param {any} regs @param {string} title @param {string} dayStr @param {number} [dag] @param {number|null} [start] */
export function findVariant(regs, title, dayStr, dag = 1, start = null) {
  const reg = regs?.[dayStr.slice(0, 7)]
  if (!reg) return null
  const day = Number(dayStr.slice(8, 10)), want = String(title || '').trim().toUpperCase(), base = baseTour(title)
  const same = (reg.tours || []).filter((x) => (x.dag || 1) === dag && baseTour(x.name) === base)
  const best = (list) => list.find((x) => x.name.toUpperCase() === want) || list[0] || null
  const today = same.filter((x) => x.days?.includes(day))
  if (start == null) return best(today)
  const startsAt = (x) => Math.min(...(x.segments || []).map((s) => s.s))
  return best(today.filter((x) => startsAt(x) === start)) || best(same.filter((x) => startsAt(x) === start)) || best(today)
}

// Hela turen för ett pass som börjar startDay (och slutar endDay vid överliggning).
// Ger segmenten i ordning med dag ('YYYY-MM-DD') och minuter, och turens första och sista minut.
// start = kalenderns starttid i minuter efter midnatt (valfri)
/** @param {any} regs @param {string} title @param {string} startDay @param {string} [endDay] @param {number|null} [start] */
export function tourPlan(regs, title, startDay, endDay = startDay, start = null) {
  const v1 = findVariant(regs, title, startDay, 1, start)
  if (!v1) return null
  const parts = [[startDay, v1]]
  if (endDay !== startDay) {
    const v2 = findVariant(regs, title, endDay, 2) || findVariant(regs, title, endDay.slice(0, 7) === startDay.slice(0, 7) ? endDay : startDay, 2)
    if (!v2) return { variant: v1.name, segments: segs(parts), missingDay2: true }
    parts.push([endDay, v2])
  }
  return { variant: v1.name, segments: segs(parts) }
}
// Personalbyte ligger ovanpå tåget i registret och hoppas över, annars blir det dubbelt
function segs(parts) {
  const out = []
  for (const [day, v] of parts) {
    const list = (v.segments || []).filter((s) => s.e > s.s)
    for (const s of list) {
      if (s.type === 'personalbyte' && list.some((t) => t.type === 'tag' && t.s <= s.s && t.e >= s.e)) continue
      out.push({ ...s, day })
    }
  }
  return out
}

// Absolut tidpunkt i minuter räknat från startdagens midnatt (dag 2 = +1440)
export const absMin = (seg, startDay, which = 'e') => (seg.day === startDay ? 0 : 1440) + seg[which]

// Tågen i turen: tågnummer, avgångs- och ankomstdag med klockslag. Används för att fråga Trafikverket.
export function tourTrains(plan) {
  if (!plan) return []
  return plan.segments.filter((s) => s.type === 'tag' && s.train).map((s) => ({
    train: s.train, from: s.from || null, to: s.to || null,
    depDay: s.day, dep: hhmm(s.s), arrDay: s.e >= 1440 ? addDays(s.day, 1) : s.day, arr: hhmm(s.e)
  }))
}

// Överliggning: när arbetet slutar dag 1 och börjar igen dag 2, för OB-uträkningen (layoverParts i overtime.js)
const REST = new Set(['kvartstid', 'obetalt'])
export function layoverTimes(plan, startDay) {
  if (!plan || plan.missingDay2) return null
  const d1 = plan.segments.filter((s) => s.day === startDay), d2 = plan.segments.filter((s) => s.day !== startDay)
  if (!d1.length || !d2.length) return null
  const work1 = d1.filter((s) => !REST.has(s.type)), work2 = d2.filter((s) => !REST.has(s.type))
  if (!work1.length || !work2.length) return null
  return { end1: hhmm(Math.max(...work1.map((s) => s.e))), start2: hhmm(Math.min(...work2.map((s) => s.s))), auto: true }
}

// ── Övertid av försenade tåg ──
// Ett sent tåg skjuter allt efter sig. Fram till nästa tåg äts förseningen upp av pauser i tur och ordning:
// betald rast och disponibel tid ger ingen övertid, men kvartstid och obetald tid som försvinner blir övertid.
// Är det turens sista tåg blir resten övertid efter turslut.
// delays = { [tågnummer]: minuter sent vid ankomst }. Ger [{ from, to, train, delay, kind, kvarts, extra }] i minuter (kvarts = minuter av biten som låg i kvartstid) från startdagens midnatt.
// extraAt = { [station]: minuter } läggs på ett SENT tåg som slutar där, t.ex. { MC: 1 }: i Malmö klockar Trafikverket
// tåget en bit före plattformen, men arbetet räknas tills det står still och dörrarna är frilagda (Magnus 2027-01-01).
// delay i svaret har den extra minuten med (5 min enligt Trafikverket i Malmö = 6 min, även i motiveringen, Magnus 2027-01-01); extra = de tillagda minuterna.
const ABSORB_PAID = new Set(['betald_rast', 'disp'])
export function delayOvertime(plan, startDay, delays, extraAt = {}) {
  if (!plan) return []
  const list = plan.segments.map((s) => ({ ...s, a: absMin(s, startDay, 's'), b: absMin(s, startDay, 'e') })).sort((x, y) => x.a - y.a || (x.type === 'tag' ? -1 : 1))
  const end = Math.max(...list.map((s) => s.b))
  const out = []
  list.forEach((t, i) => {
    if (t.type !== 'tag' || !t.train) return
    const delay = Math.round(delays?.[t.train] || 0)
    if (delay <= 0) return
    const extra = extraAt?.[t.to] || 0
    let left = delay + extra
    const late = delay + extra
    for (let j = i + 1; j < list.length && left > 0; j++) {
      const s = list[j]
      if (s.a < t.b) continue // ligger ovanpå tåget
      if (s.type === 'tag') return // nästa tåg: dess egen försening räknas för sig
      const len = s.b - s.a
      if (ABSORB_PAID.has(s.type)) left -= Math.min(left, len)
      else if (REST.has(s.type)) {
        const eat = Math.min(left, len)
        push(out, { from: s.a, to: s.a + eat, train: t.train, delay: late, kind: s.type, kvarts: s.type === 'kvartstid' ? eat : 0, extra })
        left -= eat
      }
    }
    if (left > 0) push(out, { from: end, to: end + left, train: t.train, delay: late, kind: 'turslut', kvarts: 0, extra })
  })
  return out
}
// Slår ihop bitar som ligger kant i kant (t.ex. kvartstid som går över i obetald vila)
function push(out, x) {
  const last = out[out.length - 1]
  if (last && last.train === x.train && last.to === x.from) { last.to = x.to; last.kvarts += x.kvarts; if (last.kind !== x.kind) last.kind = `${last.kind}+${x.kind}` }
  else out.push(x)
}

export const KIND_LABEL = { turslut: 'efter turslut', kvartstid: 'i kvartstiden', obetalt: 'i obetald tid', 'kvartstid+obetalt': 'i kvartstid och obetald tid', 'obetalt+kvartstid': 'i obetald tid och kvartstid' }
