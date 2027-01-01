// Enkel läsare för .ics-filer (kalenderexport från iPhone, Google, skolan m.m.)
// Läser VEVENT med titel, start, slut, plats och UID. Återkommande händelser
// (RRULE) sparas och visas i kalendern.

function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '')
}

function unescape(v) {
  return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')
}

// Finns dagen? (t.ex. inte månad 13 eller 31 april)
const validDay = (y, m, d) => m >= 0 && m <= 11 && d >= 1 && d <= new Date(y, m + 1, 0).getDate()

export function parseIcsDate(value, params = '') {
  const v = value.trim()
  if (/VALUE=DATE(?!-)/i.test(params) || /^\d{8}$/.test(v)) {
    if (!/^\d{8}$/.test(v)) return null
    const y = +v.slice(0, 4), m = +v.slice(4, 6) - 1, d = +v.slice(6, 8)
    if (!validDay(y, m, d)) return null
    return { date: new Date(y, m, d), allDay: true }
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s = '0', z] = m
  if (!validDay(+y, +mo - 1, +d) || +h > 23 || +mi > 59 || +s > 60) return null
  const date = z
    ? new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s))
    : new Date(+y, +mo - 1, +d, +h, +mi, +s) // TZID/flytande tid tolkas som lokal tid
  return { date, allDay: false }
}

// "P1DT2H30M", "PT45M", "P2W" i millisekunder. Null om det inte går att läsa eller är noll/bakåt.
export function parseDuration(v) {
  const m = String(v).trim().match(/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i)
  if (!m) return null
  const [, w = 0, d = 0, h = 0, mi = 0, s = 0] = m
  const days = +w * 7 + +d, rest = ((+h * 60 + +mi) * 60 + +s) * 1000
  return days || rest ? { days, rest } : null
}
// Hela dagar läggs på i kalenderdagar, så att det blir rätt när klockan ställs om
const plusDuration = (start, x) => { const e = new Date(start); e.setDate(e.getDate() + x.days); return new Date(e.getTime() + x.rest) }

export function parseIcs(text) {
  const lines = unfold(text || '').split('\n').map((l) => l.replace(/\s+$/, ''))
  const events = []
  let cur = null
  let nested = 0 // inne i t.ex. VALARM i en händelse: deras SUMMARY m.m. hör inte till händelsen
  for (const line of lines) {
    const up = line.toUpperCase()
    if (up === 'BEGIN:VEVENT') { cur = { exdates: [] }; nested = 0; continue }
    if (up === 'END:VEVENT') {
      if (cur && cur.start) {
        events.push({
          uid: cur.uid || `${cur.title}-${cur.start.date.toISOString()}`,
          title: cur.title || '(utan titel)',
          location: cur.location || null,
          allDay: cur.start.allDay,
          start: cur.start.date,
          end: cur.end ? cur.end.date : cur.duration ? plusDuration(cur.start.date, cur.duration) : null,
          rrule: cur.rrule || null,
          exdates: cur.exdates,
          recurrenceId: cur.recurrenceId || null,
          cancelled: cur.cancelled || false
        })
      }
      cur = null
      continue
    }
    if (!cur) continue
    if (up.startsWith('BEGIN:')) { nested++; continue }
    if (up.startsWith('END:')) { nested = Math.max(0, nested - 1); continue }
    if (nested) continue
    const idx = line.indexOf(':')
    if (idx < 0) continue
    const left = line.slice(0, idx)
    const value = line.slice(idx + 1)
    const [name, ...paramParts] = left.split(';')
    const params = paramParts.join(';')
    switch (name.toUpperCase()) {
      case 'SUMMARY': cur.title = unescape(value); break
      case 'LOCATION': cur.location = unescape(value); break
      case 'UID': cur.uid = value.trim(); break
      case 'DTSTART': cur.start = parseIcsDate(value, params); break
      case 'DTEND': cur.end = parseIcsDate(value, params); break
      case 'DURATION': cur.duration = parseDuration(value); break
      case 'RRULE': cur.rrule = value.trim(); break
      case 'STATUS': cur.cancelled = /^CANCELLED$/i.test(value.trim()); break
      case 'EXDATE':
        for (const v of value.split(',')) { const d = parseIcsDate(v, params); if (d) cur.exdates.push(d.date.toISOString()) }
        break
      case 'RECURRENCE-ID': { const d = parseIcsDate(value, params); if (d) cur.recurrenceId = d.date.toISOString(); break }
    }
  }
  return resolveOverrides(events).map(prelimDisp)
}

// Disp = en arbetsdag där SJ inte vet tiderna än. Kommer den som heldag eller 00–24 får den
// preliminärt 08–17, så att den inte ser ut som en överliggning. Riktiga tider från SJ rörs inte,
// och disp-block inne i en tur (turregistret) har inget med det här att göra.
export const PRELIM_DISP = { from: 8, to: 17 }
export const isDispTitle = (t) => /^disp(onibel)?\.?$/i.test(String(t || '').trim())
export function prelimDisp(e) {
  if (e.rrule || !isDispTitle(e.title)) return e
  const day = new Date(e.start); day.setHours(0, 0, 0, 0)
  const next = new Date(day); next.setDate(next.getDate() + 1)
  const unknown = e.allDay ? !e.end || +e.end <= +next : +e.start === +day && (!e.end || +e.end === +next)
  if (!unknown) return e
  const start = new Date(day); start.setHours(PRELIM_DISP.from)
  const end = new Date(day); end.setHours(PRELIM_DISP.to)
  return { ...e, allDay: false, start, end }
}
// Disp med de preliminära tiderna (för "prel." i kalendern)
export const isPrelimDisp = (o) => !o.all_day && isDispTitle(o.title) && !!o.end
  && new Date(o.start).getHours() === PRELIM_DISP.from && new Date(o.start).getMinutes() === 0
  && new Date(o.end).getHours() === PRELIM_DISP.to && new Date(o.end).getMinutes() === 0

// Ett ändrat tillfälle i en serie (RECURRENCE-ID) har samma UID som serien. Det ursprungliga
// tillfället tas bort ur serien, och det ändrade blir en egen händelse med eget id.
// Inställda tillfällen (STATUS:CANCELLED) tas bara bort.
function resolveOverrides(events) {
  const masters = new Map(events.filter((e) => !e.recurrenceId).map((e) => [e.uid, e]))
  const out = []
  for (const e of events) {
    if (!e.recurrenceId) { if (!e.cancelled) out.push(e); continue }
    const master = masters.get(e.uid)
    if (master && !master.exdates.includes(e.recurrenceId)) master.exdates.push(e.recurrenceId)
    if (!e.cancelled) out.push({ ...e, uid: `${e.uid}/${e.recurrenceId}` })
  }
  return out
}

// Källa för en UID, så att en import bara rör händelser från samma kalender
// ("…@google.com" → "google.com", "1001008723_8958…" → "1001008723")
const sourceOf = (uid) => (uid.includes('@') ? uid.split('@').pop() : uid.split(/[_/]/)[0])

// Händelser från en tidigare import (samma person och källa) inom nya filens datumspann
// som inte längre finns i filen, t.ex. en tur som bytts. Återkommande händelser rörs inte.
export function staleImported(existing, parsed, memberId) {
  const single = parsed.filter((p) => !p.rrule && p.uid)
  if (!single.length) return []
  const day0 = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
  const from = day0(new Date(Math.min(...single.map((p) => p.start))))
  const to = day0(new Date(Math.max(...single.map((p) => p.start)))); to.setDate(to.getDate() + 1)
  const uids = new Set(parsed.map((p) => p.uid))
  const sources = new Set(single.map((p) => sourceOf(p.uid)))
  return existing.filter((e) => e.ics_uid && !e.rrule && (e.member_id || null) === (memberId || null) && !uids.has(e.ics_uid)
    && sources.has(sourceOf(e.ics_uid)) && new Date(e.starts_at) >= from && new Date(e.starts_at) < to)
}

// Ser ut som ett turnummer ur SJ:s schema (M1L544, M1LJO1, M1L021I): bokstäver och siffror, minst en siffra
export const isTourTitle = (t) => /^(?=.*\d)[A-Z0-9]{4,10}$/i.test(String(t || '').trim())

// Jämför filen med det som redan finns och räknar ut vad importen skulle göra, utan att spara något.
// Det som ändrats här i appen (namn, plats, person, påminnelse, kategori) behålls, bara tiderna uppdateras.
// Heter en händelse något annat i filen än i appen hamnar den i renamed, så att man själv får välja (takeNames).
export function planImport(parsed0, existing, { householdId, memberId = null, takeNames = false, categoryOf = () => null }) {
  const parsed = [...new Map(parsed0.map((p) => [p.uid, p])).values()] // samma id två gånger i filen: den sista gäller
  const byUid = new Map(existing.filter((e) => e.ics_uid && e.household_id === householdId).map((e) => [e.ics_uid, e]))
  const same = (a, b) => (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null)
  const out = { rows: [], added: [], changed: [], unchanged: 0, renamed: [], removed: staleImported(existing.filter((e) => e.household_id === householdId), parsed, memberId) }
  for (const p of parsed) {
    const old = byUid.get(p.uid)
    const v = { all_day: p.allDay, starts_at: p.start.toISOString(), ends_at: p.end ? p.end.toISOString() : null, rrule: p.rrule }
    const exdates = [...new Set([...(old?.exdates || []).map((d) => new Date(d).toISOString()), ...p.exdates])]
    if (!old) {
      const row = { household_id: householdId, ics_uid: p.uid, title: p.title, location: p.location, member_id: memberId, remind_minutes: p.allDay ? 0 : 30, category: categoryOf(p.title) || null, reminded_at: null, ...v, exdates }
      out.rows.push(row); out.added.push(row)
      continue
    }
    const renamed = old.title !== p.title
    if (renamed) out.renamed.push({ old: old.title, title: p.title, starts_at: v.starts_at })
    // En tur som bytts i appen (Byt tur) behåller sina tider så länge man behåller våra namn,
    // annars skulle en gammal fil lägga tillbaka den gamla turens tider under det nya turnumret
    if (renamed && !takeNames && isTourTitle(old.title) && isTourTitle(p.title)) { out.unchanged++; continue }
    const moved = !same(old.starts_at, v.starts_at) || !same(old.ends_at, v.ends_at) || !!old.all_day !== p.allDay || (old.rrule || null) !== (p.rrule || null)
    if (!moved && exdates.length === (old.exdates || []).length && !(renamed && takeNames)) { out.unchanged++; continue }
    const title = takeNames ? p.title : old.title
    const row = { household_id: householdId, ics_uid: p.uid, title, location: old.location ?? null, member_id: old.member_id ?? null, remind_minutes: old.remind_minutes ?? 0,
      category: old.category || categoryOf(title) || null, reminded_at: same(old.starts_at, v.starts_at) ? old.reminded_at ?? null : null, ...v, exdates }
    out.rows.push(row); out.changed.push({ ...row, was: old })
  }
  return out
}
