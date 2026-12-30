// Tjänster ur SJ:s IVU (Duty schedule details), en rad per tjänst och dag, sparas i work_duties.
// Rad: 'YYYY-MM-DD|tur|HH:MM|HH:MM[+]|HH:MM-HH:MM Typ; …'  ("+" = slutar nästa dag)
// Typer: Fulltid = betald rast, Kvartstid = betald med ¼, Obetald = obetald tid, Disp = disponibel tid. Resten av turen är arbete.
// Tjänster med ett datum som namn (t.ex. 22/01/2026) är andra tjänster än turer, t.ex. utbildning. De saknar raster.
// En sådan som går 01:00–23:59 är en heldag borta (frånvaro) och räknas inte som arbetstid.
const TYPE = { fulltid: 'betald_rast', kvartstid: 'kvartstid', obetald: 'obetalt', disp: 'disp' }
const min = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
const pad = (n) => String(n).padStart(2, '0')
const hhmm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`
const addDay = (d) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10) }

// Ger { day, tour, kind: 'tur' | 'annan' | 'franvaro', start: 'HH:MM', end: 'HH:MM', endDay, segments: [{ type, s, e }] }
// s och e är minuter efter startdagens midnatt (över 1440 = nästa dag). Luckorna mellan raster är arbete.
export function parseIvuLine(line) {
  const [day, tour0, start, end, rests = ''] = String(line).split('|').map((x) => x.trim())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !tour0 || !/^\d\d:\d\d$/.test(start || '') || !/^\d\d:\d\d\+?$/.test(end || '')) return null
  const tur = /^[A-Z][A-Z0-9]*$/i.test(tour0)
  const s = min(start)
  let e = min(end.slice(0, 5)) + (end.endsWith('+') ? 1440 : 0)
  if (e <= s) e += 1440
  const kind = tur ? 'tur' : (s <= 60 && e % 1440 >= 23 * 60 + 59) || e - s >= 22 * 60 ? 'franvaro' : 'annan'
  // IVU listar rasterna i tidsordning: en tid som är tidigare än den förra ligger efter midnatt
  let off = 0, prev = s
  const list = rests.split(';').map((r) => r.trim().match(/^(\d\d:\d\d)-(\d\d:\d\d)\s+(\S+)/)).filter(Boolean).map(([, a, b, t]) => {
    let x = min(a) + off
    while (x < prev) { off += 1440; x += 1440 }
    let y = min(b) + off
    while (y <= x) y += 1440
    prev = x
    return { type: TYPE[t.toLowerCase()] || 'betald_rast', s: x, e: y }
  }).sort((p, q) => p.s - q.s)
  const segments = []
  let at = s
  for (const r of list) {
    const a = Math.max(r.s, at), b = Math.min(r.e, e)
    if (a > at) segments.push({ type: 'arbete', s: at, e: a })
    if (b > a) segments.push({ ...r, s: a, e: b })
    at = Math.max(at, b)
  }
  if (e > at) segments.push({ type: 'arbete', s: at, e })
  return { day, tour: tur ? tour0.toUpperCase() : 'Annan tjänst', kind, start: hhmm(s), end: hhmm(e), endDay: e > 1440 ? addDay(day) : day, segments }
}

// Rader för work_duties. Samma tjänst på flera dagar (t.ex. 25/03–27/03) blir en rad per dag.
export function ivuDutyRows(lines, memberId, householdId) {
  const out = new Map()
  for (const line of lines) {
    const d = parseIvuLine(line)
    if (!d) continue
    out.set(`${d.day}|${d.start}`, { member_id: memberId, household_id: householdId, day: d.day, tour: d.tour, kind: d.kind, start_time: d.start, segments: d.segments, source: 'ivu' })
  }
  return [...out.values()]
}
