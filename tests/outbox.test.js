// Ändringar som gjorts utan nät: nekas de av servern ska de ligga kvar tills man bestämt sig.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const store = {}
vi.stubGlobal('localStorage', { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v } })
vi.stubGlobal('navigator', { onLine: true })
vi.stubGlobal('window', { addEventListener() {}, dispatchEvent() {} })
vi.useFakeTimers()
let answer
const sent = []
const run = (op, table) => { sent.push([op, table]); return Promise.resolve(answer(op, table)) }
vi.mock('../src/supabase', () => ({ supabase: { from: (t) => ({ upsert: () => run('insert', t), update: () => ({ eq: () => run('update', t) }), delete: () => ({ eq: () => run('delete', t) }) }) } }))
const { flushOutbox, pendingCount, failedChanges, retryFailed, dropFailed } = await import('../src/useTable.js')

const change = { table: 'chores', op: 'update', id: '1', values: { done: true } }
const NO = { error: { message: 'new row violates row-level security policy' } }
beforeEach(() => { store.outbox = JSON.stringify([change]); delete store['outbox-failed']; sent.length = 0 })

describe('ändringar utan nät', () => {
  it('Fixad bugg: nekad ändring försvinner inte', async () => {
    answer = () => NO
    await flushOutbox()
    expect(pendingCount()).toBe(0)
    expect(failedChanges()).toMatchObject([change])
  })
  it('försök igen skickar den på nytt, och då är den borta', async () => {
    answer = () => NO
    await flushOutbox()
    answer = () => ({ error: null })
    await retryFailed()
    expect([pendingCount(), failedChanges()]).toEqual([0, []])
    expect(sent).toHaveLength(2)
  })
  it('nätfel: ligger kvar i kön', async () => {
    answer = () => ({ error: { message: 'Failed to fetch' } })
    await flushOutbox()
    expect([pendingCount(), failedChanges()]).toEqual([1, []])
  })
  it('en nekad ändring stoppar inte resten, och följer med sin nya rad', async () => {
    store.outbox = JSON.stringify([{ table: 'notes', op: 'insert', rows: [{ id: 'n' }] }, { table: 'notes', op: 'update', id: 'n', values: {} }, change])
    answer = (op, t) => (t === 'notes' ? NO : { error: null })
    await flushOutbox()
    expect(failedChanges().map((f) => f.op)).toEqual(['insert', 'update'])
    expect(sent.at(-1)).toEqual(['update', 'chores'])
    dropFailed()
    expect(failedChanges()).toEqual([])
  })
})
