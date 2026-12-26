// Övertid & OB för kollegor. Ingen inloggning: kollegor har en gemensam kod, den som laddar upp turregistret en adminkod.
// Koderna ligger i app_secrets (kollega_code, kollega_admin). Schemat skickas aldrig hit, bara månader och tågnummer.
//   { action: 'registers', kod, months: ['2026-12'] }          → { registers: { '2026-12': { month, tours } } }
//   { action: 'trains', kod, keys: ['545|2026-12-20|07:12|09:40'] } → { rows: [...] }
//   { action: 'save_register', admin, register }                  → sparar ett tolkat turregister (från /api/turregister)
//   { action: 'fetch' } med x-cron-secret                         → hämtar verkliga tider från Trafikverket för alla tåg i registret
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'

const TZ = 'Europe/Stockholm'
const API = 'https://api.trafikinfo.trafikverket.se/v2/data.json'
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

const localDay = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`
const esc = (s: string) => s.replace(/[^0-9A-Za-z,:.+\-]/g, '')
const MONTH = /^\d{4}-\d{2}$/, KEY = /^(\d{1,6})\|(\d{4}-\d{2}-\d{2})\|(\d{2}:\d{2})\|(\d{2}:\d{2})$/

// Enkel broms mot gissning av koden: högst 20 fel per adress och timme (minnet nollställs när funktionen startas om)
const fails = new Map<string, { n: number, t: number }>()
const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'okänd'
function blocked(ip: string) { const f = fails.get(ip); return !!f && Date.now() - f.t < 3600000 && f.n >= 20 }
function fail(ip: string) { const f = fails.get(ip); fails.set(ip, f && Date.now() - f.t < 3600000 ? { n: f.n + 1, t: f.t } : { n: 1, t: Date.now() }) }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Använd POST' }, 405)
  const { data: secrets } = await db.from('app_secrets').select('name, value').in('name', ['kollega_code', 'kollega_admin', 'cron_secret', 'trafikverket_key'])
  const s = Object.fromEntries((secrets ?? []).map((r) => [r.name, r.value]))
  const body = await req.json().catch(() => ({}))
  const ip = ipOf(req)

  if (body.action === 'fetch') {
    if (!s.cron_secret || req.headers.get('x-cron-secret') !== s.cron_secret) return json({ error: 'Nej' }, 401)
    return json(await fetchTimes(Deno.env.get('TRAFIKVERKET_API_KEY') || s.trafikverket_key))
  }

  if (blocked(ip)) return json({ error: 'För många fel försök. Vänta en stund.' }, 429)

  if (body.action === 'save_register') {
    if (!s.kollega_admin || body.admin !== s.kollega_admin) { fail(ip); return json({ error: 'Fel adminkod' }, 401) }
    const r = body.register
    if (!r || !MONTH.test(r.month) || !Array.isArray(r.tours) || !r.tours.length) return json({ error: 'Turregistret saknar månad eller turer' }, 400)
    // Bara det som behövs för uträkningen sparas
    const tours = r.tours.map((t: any) => ({ name: String(t.name), dag: Number(t.dag) || 1, days: (t.days || []).map(Number), segments: (t.segments || []).map((x: any) => ({ type: String(x.type), s: Number(x.s), e: Number(x.e), ...(x.train ? { train: String(x.train) } : {}), ...(x.from ? { from: String(x.from) } : {}), ...(x.to ? { to: String(x.to) } : {}) })) }))
    const { error } = await db.from('kollega_registers').upsert({ month: r.month, station: r.station ?? null, tours, uploaded_at: new Date().toISOString() })
    if (error) return json({ error: error.message }, 500)
    // Hämta tider för de senaste dygnen direkt, så att man ser att det fungerar
    const fetched = await fetchTimes(Deno.env.get('TRAFIKVERKET_API_KEY') || s.trafikverket_key).catch(() => null)
    return json({ ok: true, month: r.month, count: tours.length, fetched })
  }

  if (!s.kollega_code || body.kod !== s.kollega_code) { fail(ip); return json({ error: 'Fel kod' }, 401) }

  if (body.action === 'registers') {
    const months = (Array.isArray(body.months) ? body.months : []).filter((m: unknown) => typeof m === 'string' && MONTH.test(m)).slice(0, 24)
    if (!months.length) return json({ registers: {} })
    const { data, error } = await db.from('kollega_registers').select('month, tours').in('month', months)
    if (error) return json({ error: error.message }, 500)
    return json({ registers: Object.fromEntries((data ?? []).map((r) => [r.month, r])) })
  }

  if (body.action === 'trains') {
    const keys = (Array.isArray(body.keys) ? body.keys : []).map((k: unknown) => typeof k === 'string' ? k.match(KEY) : null).filter(Boolean).slice(0, 3000) as RegExpMatchArray[]
    if (!keys.length) return json({ rows: [] })
    const days = [...new Set(keys.map((k) => k[2]))].sort()
    const trains = [...new Set(keys.map((k) => k[1]))]
    const rows: any[] = []
    for (let i = 0; i < trains.length; i += 200) {
      const { data, error } = await db.from('kollega_train_times').select('train, dep_day, arr_day, adv_dep, adv_arr, act_dep, act_arr, tv_adv_arr, canceled, reason')
        .in('train', trains.slice(i, i + 200)).gte('dep_day', days[0]).lte('dep_day', days[days.length - 1])
      if (error) return json({ error: error.message }, 500)
      rows.push(...(data ?? []))
    }
    const want = new Set(keys.map((k) => k[0]))
    return json({ rows: rows.filter((r) => want.has(`${r.train}|${r.dep_day}|${r.adv_dep}|${r.adv_arr}`)) })
  }

  return json({ error: 'Okänd åtgärd' }, 400)
})

type Leg = { train: string, depDay: string, dep: string, arrDay: string, arr: string }

// Alla tågsträckor i registret som går en viss dag. Dag 2-rader i registret har sina egna datum.
function legsOn(regs: Record<string, any>, day: string): Leg[] {
  const reg = regs[day.slice(0, 7)]
  if (!reg) return []
  const d = Number(day.slice(8, 10)), out = new Map<string, Leg>()
  for (const t of reg.tours || []) {
    if (!t.days?.includes(d)) continue
    for (const x of t.segments || []) {
      if (x.type !== 'tag' || !x.train || !(x.e > x.s)) continue
      const leg = { train: x.train, depDay: day, dep: hhmm(x.s), arrDay: x.e >= 1440 ? addDays(day, 1) : day, arr: hhmm(x.e) }
      out.set(`${leg.train}|${leg.depDay}|${leg.dep}|${leg.arr}`, leg)
    }
  }
  return [...out.values()]
}

// Trafikverket sparar verkliga tider bara något dygn bakåt, så hämtningen går löpande (pg_cron var 30:e minut)
async function fetchTimes(key: string | undefined) {
  if (!key) return { error: 'Nyckeln till Trafikverket saknas' }
  const today = localDay(new Date()), from = addDays(today, -2)
  const months = [...new Set([from.slice(0, 7), today.slice(0, 7)])]
  const { data: regRows } = await db.from('kollega_registers').select('month, tours').in('month', months)
  const regs = Object.fromEntries((regRows ?? []).map((r) => [r.month, r]))
  const legs: Leg[] = []
  for (let d = from; d <= today; d = addDays(d, 1)) legs.push(...legsOn(regs, d))
  if (!legs.length) return { legs: 0 }

  const { data: done } = await db.from('kollega_train_times').select('train, dep_day, adv_dep, adv_arr, act_arr, canceled').gte('dep_day', from).lte('dep_day', today)
  const finished = new Set((done ?? []).filter((r) => r.act_arr || r.canceled).map((r) => `${r.train}|${r.dep_day}|${r.adv_dep}|${r.adv_arr}`))
  const now = Date.now()
  // Bara tåg som har avgått och inte redan har en verklig ankomst
  const todo = legs.filter((l) => !finished.has(`${l.train}|${l.depDay}|${l.dep}|${l.arr}`) && new Date(`${l.depDay}T${l.dep}:00+01:00`).getTime() < now)

  const rows: any[] = []
  for (const day of [...new Set(todo.map((l) => l.depDay))]) {
    const dayLegs = todo.filter((l) => l.depDay === day)
    const all: any[] = []
    const trains = [...new Set(dayLegs.map((l) => l.train))]
    for (let i = 0; i < trains.length; i += 150) {
      const xml = `<REQUEST><LOGIN authenticationkey="${esc(key)}"/>` +
        `<QUERY objecttype="TrainAnnouncement" schemaversion="1.9"><FILTER><AND>` +
        `<IN name="AdvertisedTrainIdent" value="${esc(trains.slice(i, i + 150).join(','))}"/>` +
        `<GT name="AdvertisedTimeAtLocation" value="${day}T00:00:00"/><LT name="AdvertisedTimeAtLocation" value="${addDays(day, 1)}T12:00:00"/>` +
        `</AND></FILTER><INCLUDE>AdvertisedTrainIdent</INCLUDE><INCLUDE>ActivityType</INCLUDE><INCLUDE>LocationSignature</INCLUDE>` +
        `<INCLUDE>AdvertisedTimeAtLocation</INCLUDE><INCLUDE>TimeAtLocation</INCLUDE><INCLUDE>Canceled</INCLUDE>` +
        `<INCLUDE>Deviation</INCLUDE><INCLUDE>Operator</INCLUDE><INCLUDE>InformationOwner</INCLUDE></QUERY></REQUEST>`
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'text/xml' }, body: xml, signal: AbortSignal.timeout(20000) })
      if (!r.ok) return { error: `Trafikverket svarade ${r.status}`, detail: (await r.text()).slice(0, 300) }
      all.push(...((await r.json())?.RESPONSE?.RESULT?.[0]?.TrainAnnouncement ?? []))
    }
    // Bara SJ:s tåg (samma tågnummer kan finnas hos andra bolag), per tåg. Saknas uppgiften används allt.
    const isSJ = (a: any) => /\bSJ\b/i.test(`${a.Operator ?? ''} ${a.InformationOwner ?? ''}`)
    const byTrain = new Map<string, any[]>()
    for (const a of all) { const l = byTrain.get(a.AdvertisedTrainIdent) || []; l.push(a); byTrain.set(a.AdvertisedTrainIdent, l) }
    for (const l of dayLegs) {
      const list = byTrain.get(l.train) || []
      const ann = list.some(isSJ) ? list.filter(isSJ) : list
      // Rätt station hittas på tiden: den annonserade ankomsten/avgången som stämmer med turen (±3 min)
      const pick = (kind: string, d: string, hm: string) => ann
        .filter((a: any) => a.ActivityType === kind && a.AdvertisedTimeAtLocation?.slice(0, 10) === d)
        .map((a: any) => ({ a, diff: Math.abs(mins(a.AdvertisedTimeAtLocation.slice(11, 16)) - mins(hm)) }))
        .filter((x: any) => x.diff <= 3).sort((x: any, y: any) => x.diff - y.diff)[0]?.a
      const arr = pick('Ankomst', l.arrDay, l.arr), dep = pick('Avgang', l.depDay, l.dep)
      if (!arr && !dep) continue
      const until = (arr?.AdvertisedTimeAtLocation ?? `${l.arrDay}T${l.arr}`).slice(0, 16)
      const start = (dep?.AdvertisedTimeAtLocation ?? `${l.depDay}T${l.dep}`).slice(0, 16)
      const reasons = [...new Set(ann
        .filter((a: any) => a.AdvertisedTimeAtLocation.slice(0, 16) >= start && a.AdvertisedTimeAtLocation.slice(0, 16) <= until)
        .flatMap((a: any) => (a.Deviation ?? []).map((d: any) => d.Description).filter(Boolean)))]
      rows.push({
        train: l.train, dep_day: l.depDay, arr_day: l.arrDay, adv_dep: l.dep, adv_arr: l.arr,
        act_dep: dep?.TimeAtLocation ?? null, act_arr: arr?.TimeAtLocation ?? null, tv_adv_arr: arr?.AdvertisedTimeAtLocation ?? null,
        canceled: !!(arr?.Canceled || dep?.Canceled), reason: reasons.join('. ') || null, fetched_at: new Date().toISOString()
      })
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from('kollega_train_times').upsert(rows.slice(i, i + 500))
    if (error) return { error: error.message }
  }
  return { legs: legs.length, todo: todo.length, saved: rows.length, arrived: rows.filter((r) => r.act_arr).length }
}
