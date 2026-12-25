import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { alertError } from './lib/errors'
import { isTest, TEST_TABLES } from './lib/testmode'
import { offerUndo } from './lib/undo'
import { sinceFilter, fetchAll } from './lib/fetchRows'

// Tabeller där delade barns rader från det andra hushållet också ska med.
// Där sköter databasens behörighetsregler vad vi får se.
const SHARED = new Set(['events', 'vab_days', 'members', 'custody', 'cars', 'messages', 'custody_exceptions', 'medicines', 'packing_items', 'medicine_takes', 'chores', 'child_info'])
// Tabeller utan household_id-kolumn
const NO_HOUSEHOLD = new Set(['custody_exceptions'])

// Sparad kopia i telefonen så att appen visar något direkt vid start (och utan nät)
const cacheKey = (table, col, val) => `cache:${table}:${col}:${val}`
const readCache = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } }
const writeCache = (k, rows) => { try { localStorage.setItem(k, JSON.stringify(rows)) } catch { /* fullt, strunt i det */ } }

// Ändringar som gjorts utan nät skickas när nätet är tillbaka
const OUTBOX = 'outbox'
const readOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX) || '[]') } catch { return [] } }
const writeOutbox = (q) => { try { localStorage.setItem(OUTBOX, JSON.stringify(q)) } catch { /* */ } }
// Ändringar som servern sa nej till ligger kvar här tills man försöker igen eller tar bort dem
const FAILED = 'outbox-failed'
const readFailed = () => { try { return JSON.parse(localStorage.getItem(FAILED) || '[]') } catch { return [] } }
const writeFailed = (q) => { try { localStorage.setItem(FAILED, JSON.stringify(q)) } catch { /* */ } }
const offlineError = (error) => !navigator.onLine || /fetch|network|load failed/i.test(error?.message || '')
let flushing = false
export async function flushOutbox() {
  if (flushing || !navigator.onLine) return
  flushing = true
  try {
    let q = readOutbox()
    while (q.length) {
      const m = q[0]
      let res
      // Nekades raden när den skulle läggas till måste senare ändringar av den vänta med den
      if (m.op !== 'insert' && readFailed().some((f) => f.op === 'insert' && f.rows.some((r) => r.id === m.id))) res = { error: { message: 'Raden är inte sparad' } }
      else if (m.op === 'insert') res = await supabase.from(m.table).upsert(m.rows)
      else if (m.op === 'update') res = await supabase.from(m.table).update(m.values).eq('id', m.id)
      else res = await supabase.from(m.table).delete().eq('id', m.id)
      if (res.error && offlineError(res.error)) break
      if (res.error) writeFailed([...readFailed(), { ...m, error: res.error.message }])
      q = readOutbox().slice(1)
      writeOutbox(q)
    }
  } finally {
    flushing = false
    window.dispatchEvent(new Event('outbox-flushed'))
  }
}
export const pendingCount = () => readOutbox().length
export const failedChanges = () => readFailed()
export function retryFailed() {
  const again = readFailed().map(({ error, ...m }) => m)
  writeOutbox([...readOutbox(), ...again])
  writeFailed([])
  window.dispatchEvent(new Event('outbox-changed'))
  return flushOutbox()
}
export function dropFailed() { writeFailed([]); window.dispatchEvent(new Event('outbox-changed')) }
if (typeof window !== 'undefined') {
  window.addEventListener('online', flushOutbox)
  setTimeout(flushOutbox, 3000)
}
const queue = (m) => { writeOutbox([...readOutbox(), m]); window.dispatchEvent(new Event('outbox-changed')) }

// Delade lager: alla komponenter som läser samma tabell (och filter) delar en hämtning
// och en live-prenumeration, i stället för att varje ruta på Idag öppnar sin egen.
const stores = new Map()
function storeFor(table, col, val, order, shared) {
  const key = `${table}:${col}:${val}:${order}`
  let s = stores.get(key)
  if (!s) {
    const ck = cacheKey(table, col, val) + (order === 'created_at' ? '' : `:${order}`)
    const cached = val ? readCache(ck) : null
    s = { key, ck, table, col, val, order, shared, rows: cached || [], loading: !cached, subs: new Set(), refs: 0, channel: null, timer: null }
    stores.set(key, s)
  }
  return s
}
const emit = (s) => { const v = { rows: s.rows, loading: s.loading }; for (const f of s.subs) f(v) }
const setStoreRows = (s, f) => { s.rows = typeof f === 'function' ? f(s.rows) : f; writeCache(s.ck, s.rows); emit(s) }
// Rader som väntar på att tas bort (går att ångra i några sekunder). De ska inte dyka upp igen om tabellen hämtas om.
const leaving = new Map() // id -> { table, row }
const eachStore = (table, f) => { for (const s of stores.values()) if (s.table === table) f(s) }
async function loadStore(s) {
  if (!s.val) { s.rows = []; s.loading = false; return emit(s) }
  if (readOutbox().some((m) => m.table === s.table)) { s.loading = false; return emit(s) } // vänta tills offline-ändringarna skickats
  const { data, error } = await fetchAll(() => {
    let q = supabase.from(s.table).select('*')
    if (!s.shared) q = q.eq(s.col, s.val)
    const since = sinceFilter(s.table)
    if (since) q = q.or(since)
    return q.order(s.order, { ascending: true })
  })
  s.loading = false
  if (!error) setStoreRows(s, data.filter((r) => !leaving.has(r.id))); else emit(s)
}
// Flera ändringar i rad (t.ex. någon bockar av fem varor) ger bara en ny hämtning
const soon = (s) => { clearTimeout(s.timer); s.timer = setTimeout(() => loadStore(s), 250) }
function acquire(s) {
  if (s.refs++ > 0) return
  loadStore(s)
  if (!s.val) return
  s.onFlush = () => loadStore(s)
  window.addEventListener('outbox-flushed', s.onFlush)
  s.channel = supabase
    .channel(`${s.key}-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes',
      s.shared ? { event: '*', schema: 'public', table: s.table } : { event: '*', schema: 'public', table: s.table, filter: `${s.col}=eq.${s.val}` },
      () => soon(s))
    .subscribe()
}
function release(s) {
  if (--s.refs > 0) return
  clearTimeout(s.timer)
  if (s.channel) supabase.removeChannel(s.channel)
  if (s.onFlush) window.removeEventListener('outbox-flushed', s.onFlush)
  s.channel = null; s.onFlush = null
}

// Hämtar en tabell för hushållet och håller den uppdaterad live
// när någon annan i familjen ändrar något.
// where = [kolumn, värde] hämtar på något annat än hushållet, t.ex. ['car_id', id]
export function useTable(table, householdId, order = 'created_at', where = null) {
  const shared = SHARED.has(table) && !where
  const [col, val] = where || [table === 'households' ? 'id' : 'household_id', householdId]
  const s = storeFor(table, col, val, order, shared)
  const [state, setState] = useState(() => ({ rows: s.rows, loading: s.loading }))
  useEffect(() => {
    s.subs.add(setState)
    setState({ rows: s.rows, loading: s.loading })
    acquire(s)
    return () => { s.subs.delete(setState); release(s) }
  }, [s])
  const { rows, loading } = state
  const load = useCallback(() => loadStore(s), [s])
  const setRows = (f) => setStoreRows(s, f)

  const insert = async (values) => {
    const base = where ? { [col]: val } : NO_HOUSEHOLD.has(table) ? {} : { household_id: householdId }
    const mark = TEST_TABLES.includes(table) && isTest() ? { is_test: true } : {}
    const list = (Array.isArray(values) ? values : [values]).map((v) => ({ ...base, ...v, ...mark }))
    if (!navigator.onLine) return queueInsert(list)
    const { data, error } = await supabase.from(table).insert(list).select()
    if (error) {
      if (offlineError(error)) return queueInsert(list)
      alertError(error)
    }
    load()
    return error ? null : data
  }
  const queueInsert = (list) => {
    const withIds = list.map((v) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...v }))
    queue({ table, op: 'insert', rows: withIds })
    setRows((r) => [...r, ...withIds])
    return withIds
  }
  // update och remove svarar true när det gick (eller ligger i kö utan nät), insert ger raderna eller null
  const update = async (id, v0) => {
    // I testläget märks raden som test, utanför testläget blir den riktig igen
    const values = TEST_TABLES.includes(table) ? { ...v0, is_test: isTest() } : v0
    setRows((r) => r.map((x) => (x.id === id ? { ...x, ...values } : x)))
    if (!navigator.onLine) { queue({ table, op: 'update', id, values }); return true }
    const { error } = await supabase.from(table).update(values).eq('id', id)
    if (error) {
      if (offlineError(error)) { queue({ table, op: 'update', id, values }); return true }
      alertError(error)
    }
    load()
    return !error
  }
  const remove = async (id) => {
    setRows((r) => r.filter((x) => x.id !== id))
    if (!navigator.onLine) { queue({ table, op: 'delete', id }); return true }
    const { error } = await supabase.from(table).delete().eq('id', id)
    if (error) {
      if (offlineError(error)) { queue({ table, op: 'delete', id }); return true }
      alertError(error)
    }
    load()
    return !error
  }

  // Ta bort med Ångra: raden försvinner direkt men skickas till servern först när tiden är slut.
  // after körs när den verkligen tas bort (t.ex. något som hör till).
  const drop = (id, text, after = null) => {
    const row = s.rows.find((r) => r.id === id)
    if (!row) return
    leaving.set(id, row)
    eachStore(table, (x) => setStoreRows(x, (r) => r.filter((y) => y.id !== id)))
    offerUndo(text, () => {
      leaving.delete(id)
      eachStore(table, (x) => loadStore(x))
      setRows((r) => (r.some((y) => y.id === id) ? r : [...r, row]))
    }, async (closing) => {
      if (closing || !navigator.onLine) { queue({ table, op: 'delete', id }); leaving.delete(id); after?.(); return void flushOutbox() }
      const ok = await remove(id)
      leaving.delete(id)
      if (ok) after?.(); else load()
    })
  }

  return { rows, loading, insert, update, remove, drop, reload: load }
}
