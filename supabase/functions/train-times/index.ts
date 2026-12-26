// Hämtar verkliga tider för tågen i mina turer från Trafikverkets öppna API (TrainAnnouncement)
// och sparar dem i train_times. Appen räknar sedan övertid av förseningar (src/lib/turregister.js).
// Anropas var 30:e minut av pg_cron (migrations/050) och från appen när någon vill hämta en period.
// Trafikverket sparar bara verkliga tider en kort tid bakåt, därför hämtas de löpande.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { tourPlan, tourTrains } from './turregister.js'

const TZ = 'Europe/Stockholm'
const API = 'https://api.trafikinfo.trafikverket.se/v2/data.json'
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

const localDay = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const localTime = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
const esc = (s: string) => s.replace(/[^0-9A-Za-z,:.+\-]/g, '')

type Leg = { member_id: string, household_id: string, train: string, depDay: string, dep: string, arrDay: string, arr: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const { data: secrets } = await db.from('app_secrets').select('name, value')
  const s = Object.fromEntries((secrets ?? []).map((r) => [r.name, r.value]))
  const key = Deno.env.get('TRAFIKVERKET_API_KEY') || s.trafikverket_key
  if (!key) return json({ error: 'Nyckeln till Trafikverket saknas' }, 500)

  // Vem: cron (alla med turregister) eller en inloggad person (bara den personen)
  let onlyUser: string | null = null
  if (req.headers.get('x-cron-secret') !== s.cron_secret) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
    const { data } = await db.auth.getUser(token)
    if (!data?.user) return json({ error: 'Inte inloggad' }, 401)
    onlyUser = data.user.id
  }
  const body = await req.json().catch(() => ({}))
  const today = localDay(new Date())
  let from = /^\d{4}-\d{2}-\d{2}$/.test(body.from) ? body.from : addDays(today, -1)
  const to = /^\d{4}-\d{2}-\d{2}$/.test(body.to) && body.to <= today ? body.to : today
  // Trafikverket har bara verkliga tider något dygn bakåt (provat 2026-12-26), äldre dagar ger inget
  if (from < addDays(today, -2)) from = addDays(today, -2)

  let q = db.from('tour_registers').select('member_id, household_id, month, tours, members!inner(user_id)')
  if (onlyUser) q = q.eq('members.user_id', onlyUser)
  const { data: regRows, error } = await q
  if (error) return json({ error: error.message }, 500)
  const byMember = new Map<string, { household_id: string, regs: Record<string, unknown> }>()
  for (const r of regRows ?? []) {
    const m = byMember.get(r.member_id) || { household_id: r.household_id, regs: {} as Record<string, unknown> }
    m.regs[r.month] = r; byMember.set(r.member_id, m)
  }
  if (!byMember.size) return json({ legs: 0, note: 'Inget turregister' })

  // Mina pass i perioden → turer → tåg
  const legs: Leg[] = []
  for (const [member_id, m] of byMember) {
    const { data: evs } = await db.from('events').select('title, starts_at, ends_at, all_day')
      .eq('member_id', member_id).eq('all_day', false)
      .gte('starts_at', `${addDays(from, -1)}T00:00:00Z`).lte('starts_at', `${addDays(to, 1)}T00:00:00Z`)
    for (const e of evs ?? []) {
      if (!e.ends_at) continue
      const d1 = localDay(new Date(e.starts_at)), d2 = localDay(new Date(e.ends_at))
      const plan = tourPlan(m.regs, e.title, d1, d2, mins(localTime(new Date(e.starts_at))))
      for (const t of tourTrains(plan)) if (t.depDay >= from && t.depDay <= to) legs.push({ member_id, household_id: m.household_id, ...t })
    }
  }
  if (!legs.length) return json({ legs: 0 })

  // Hoppa över tåg som redan har kommit fram och är sparade
  const { data: done } = await db.from('train_times').select('member_id, train, dep_day, act_arr, canceled').gte('dep_day', from).lte('dep_day', to)
  const finished = new Set((done ?? []).filter((r) => r.act_arr || r.canceled).map((r) => `${r.member_id}|${r.train}|${r.dep_day}`))
  const todo = legs.filter((l) => !finished.has(`${l.member_id}|${l.train}|${l.depDay}`))

  // En fråga per dag med alla tåg den dagen
  const days = [...new Set(todo.map((l) => l.depDay))]
  const rows = []
  for (const day of days) {
    const trains = [...new Set(todo.filter((l) => l.depDay === day).map((l) => l.train))]
    const xml = `<REQUEST><LOGIN authenticationkey="${esc(key)}"/>` +
      `<QUERY objecttype="TrainAnnouncement" schemaversion="1.9"><FILTER><AND>` +
      `<IN name="AdvertisedTrainIdent" value="${esc(trains.join(','))}"/>` +
      `<GT name="AdvertisedTimeAtLocation" value="${day}T00:00:00"/><LT name="AdvertisedTimeAtLocation" value="${addDays(day, 1)}T12:00:00"/>` +
      `</AND></FILTER><INCLUDE>AdvertisedTrainIdent</INCLUDE><INCLUDE>ActivityType</INCLUDE><INCLUDE>LocationSignature</INCLUDE>` +
      `<INCLUDE>AdvertisedTimeAtLocation</INCLUDE><INCLUDE>TimeAtLocation</INCLUDE><INCLUDE>Canceled</INCLUDE>` +
      `<INCLUDE>Deviation</INCLUDE><INCLUDE>Operator</INCLUDE><INCLUDE>InformationOwner</INCLUDE></QUERY></REQUEST>`
    const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'text/xml' }, body: xml, signal: AbortSignal.timeout(15000) })
    if (!r.ok) return json({ error: `Trafikverket svarade ${r.status}`, detail: (await r.text()).slice(0, 300) }, 502)
    const all = (await r.json())?.RESPONSE?.RESULT?.[0]?.TrainAnnouncement ?? []
    // Bara SJ:s tåg (samma tågnummer kan finnas hos andra bolag). Saknas uppgiften används allt.
    const isSJ = (a: any) => /\bSJ\b/i.test(`${a.Operator ?? ''} ${a.InformationOwner ?? ''}`)
    const ann = all.some(isSJ) ? all.filter(isSJ) : all
    for (const l of todo.filter((x) => x.depDay === day)) {
      // Rätt station hittas på tiden: den annonserade ankomsten/avgången som stämmer med turen (±3 min)
      const pick = (kind: string, d: string, hm: string) => ann
        .filter((a: any) => a.AdvertisedTrainIdent === l.train && a.ActivityType === kind && a.AdvertisedTimeAtLocation?.slice(0, 10) === d)
        .map((a: any) => ({ a, diff: Math.abs(mins(a.AdvertisedTimeAtLocation.slice(11, 16)) - mins(hm)) }))
        .filter((x: any) => x.diff <= 3).sort((x: any, y: any) => x.diff - y.diff)[0]?.a
      const arr = pick('Ankomst', l.arrDay, l.arr), dep = pick('Avgang', l.depDay, l.dep)
      // Orsak till förseningen (Deviation): från avgång fram till min ankomst, utan dubbletter
      const until = arr?.AdvertisedTimeAtLocation ?? `${l.arrDay}T${l.arr}`
      const from = dep?.AdvertisedTimeAtLocation ?? `${l.depDay}T${l.dep}`
      const reasons = [...new Set(ann
        .filter((a: any) => a.AdvertisedTrainIdent === l.train && a.AdvertisedTimeAtLocation >= from.slice(0, 16) && a.AdvertisedTimeAtLocation.slice(0, 16) <= until.slice(0, 16))
        .flatMap((a: any) => (a.Deviation ?? []).map((d: any) => d.Description).filter(Boolean)))]
      rows.push({
        member_id: l.member_id, household_id: l.household_id, train: l.train, dep_day: l.depDay, arr_day: l.arrDay,
        adv_dep: l.dep, adv_arr: l.arr, act_dep: dep?.TimeAtLocation ?? null, act_arr: arr?.TimeAtLocation ?? null,
        tv_adv_arr: arr?.AdvertisedTimeAtLocation ?? null, canceled: !!(arr?.Canceled || dep?.Canceled), reason: reasons.join('. ') || null, fetched_at: new Date().toISOString()
      })
    }
  }
  if (rows.length) {
    const { error: e2 } = await db.from('train_times').upsert(rows)
    if (e2) return json({ error: e2.message }, 500)
  }
  return json({ legs: legs.length, fetched: rows.length, arrived: rows.filter((r) => r.act_arr).length, from, to })
})
