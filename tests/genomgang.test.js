// Fel från genomgången 22 december 2026: ekonomi, export och inloggning.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { remaining } from '../src/lib/finance.js'
import { billInMonth, hasEarlier } from '../src/lib/repeat.js'
import { EXPORT_TABLES, NOT_EXPORTED, exportAll } from '../src/lib/exportTables.js'
import { authError, linkState } from '../src/lib/authError.js'

describe('kvar att swisha efter att månaden reglerats', () => {
  const paid = { from: 'Anna', to: 'Erik', amount: 3912, paid: true }
  const t = (from, to, amount) => [{ from, to, amount }]
  it('inte reglerad: hela beloppet', () => expect(remaining(t('Anna', 'Erik', 500), null)).toEqual(t('Anna', 'Erik', 500)))
  it('samma belopp: inget kvar', () => expect(remaining(t('Anna', 'Erik', 3912), paid)).toEqual([]))
  it('Fixad bugg: ny räkning ger bara skillnaden', () => expect(remaining(t('Anna', 'Erik', 5312), paid)).toEqual(t('Anna', 'Erik', 1400)))
  it('för mycket swishat: tillbaka', () => {
    expect(remaining(t('Anna', 'Erik', 3000), paid)).toEqual(t('Erik', 'Anna', 912))
    expect(remaining([], paid)).toEqual(t('Erik', 'Anna', 3912))
    expect(remaining(t('Erik', 'Anna', 100), paid)).toEqual(t('Erik', 'Anna', 4012))
  })
})

describe('räkningar som ändras eller slutar', () => {
  const b = { kind: 'fixed', every_months: 1, month: '2026-10-01', ended_month: '2026-12-01' }
  it('Fixad bugg: gamla månader är kvar när en räkning slutar', () =>
    expect(['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01', '2027-01-01'].map((m) => billInMonth(b, m))).toEqual([false, true, true, false, false]))
  it('frågar bara om äldre månader när det finns några', () => {
    expect(hasEarlier(b, '2026-10-01')).toBe(false)
    expect(hasEarlier(b, '2026-11-01')).toBe(true)
    expect(hasEarlier({ kind: 'fixed' }, '2026-11-01')).toBe(true)
    expect(hasEarlier({ kind: 'once', month: '2026-11-01' }, '2026-11-01')).toBe(false)
  })
})

describe('export', () => {
  it('Fixad bugg: alla tabeller i databasen är med eller uttryckligen undantagna', () => {
    const sql = readdirSync('supabase/migrations').map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n')
    const tables = [...new Set([...sql.matchAll(/^\s*create table (?:if not exists )?(?:public\.)?(\w+)/gim)].map((m) => m[1]))]
    expect(tables.length).toBeGreaterThan(40)
    expect(tables.filter((t) => !EXPORT_TABLES.includes(t) && !NOT_EXPORTED.includes(t))).toEqual([])
  })
  it('säger vilka tabeller som inte gick att hämta, och hämtar mer än 1000 rader', async () => {
    const rows = Array.from({ length: 1500 }, (_, id) => ({ id }))
    const from = (t) => {
      let r = [0, 999]
      const q = { select: () => q, eq: () => q, order: () => q, range: (a, b) => { r = [a, b]; return q },
        then: (ok) => ok(t === 'bills' ? { data: null, error: { message: 'nej' } } : { data: t === 'events' ? rows.slice(r[0], r[1] + 1) : [], error: null }) }
      return q
    }
    const { out, failed } = await exportAll({ from }, 'h')
    expect(failed).toEqual(['bills'])
    expect(out.events).toHaveLength(1500)
  })
})

describe('inloggning', () => {
  it('Fixad bugg: fel visas på svenska', () => {
    expect(authError({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe('Fel e-post eller lösenord.')
    expect(authError({ message: 'Failed to fetch' })).toContain('Ingen kontakt')
    expect(authError({ message: 'Some new thing' })).toBe('Något gick fel. Försök igen om en stund.')
  })
  it('känner igen länken i återställningsmejlet', () => {
    expect(linkState('#access_token=x&type=recovery')).toBe('recovery')
    expect(linkState('#error=access_denied&error_code=otp_expired')).toBe('expired')
    expect(linkState('')).toBe(null)
  })
})
