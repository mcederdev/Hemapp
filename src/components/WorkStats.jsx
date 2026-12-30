import { useMemo, useState } from 'react'
import { useTable } from '../useTable'
import { today } from '../lib/dates'
import { expandEvents } from '../lib/events'
import { guessCategory } from '../lib/categories'
import { tourKey } from '../lib/overtime'
import { regsByMonth, shiftTours, autoLayovers } from '../lib/trainOvertime'
import { paidByMonth, sumMonths, TURSNITT_DAY, TURSNITT_MONTH } from '../lib/paidTime'
import { useOvertimeSettings } from './Overtime'

const h1 = (m) => (m / 60).toLocaleString('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' h'
const diff = (m) => (m >= 0 ? '+' : '−') + h1(Math.abs(m))
const hm = (m) => { const r = Math.round(m); return `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, '0')} min` }
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0).toLocaleString('sv-SE') + ' %'
const monthLong = (k) => new Date(k + '-15T12:00').toLocaleDateString('sv-SE', { month: 'long' })

// Jobbpass i schemat för den inloggade. Används för att visa fliken bara för den som har jobbpass.
export function useMyShifts(householdId, me, household) {
  const events = useTable('events', householdId, 'starts_at')
  const rules = household?.category_rules || []
  const t = today()
  return useMemo(() => {
    const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7))
    const from = new Date(y - 1, 0, 1), to = new Date(y, m, 1) // förra årets början till slutet av den här månaden
    const jobs = events.rows.filter((e) => e.member_id === me?.id && !e.all_day && (e.category || guessCategory(e.title, rules)) === 'jobb')
    return expandEvents(jobs, from, to).filter((o) => o.start >= from && o.start < to)
  }, [events.rows, household?.category_rules, me?.id, t])
}

// Statistik → Arbetstid: betald arbetstid per månad och år mot tursnittet, och hur mycket som är kvartstid
export default function WorkStats({ householdId, me, household, shifts }) {
  const { s } = useOvertimeSettings(householdId, me)
  const ot = useTable('overtime', householdId, 'starts_at')
  const regT = useTable('tour_registers', householdId, 'uploaded_at')
  const dutyT = useTable('work_duties', householdId, 'day')
  const duties = useMemo(() => dutyT.rows.filter((r) => r.member_id === me.id), [dutyT.rows, me.id])
  const regs = useMemo(() => regsByMonth(regT.rows.filter((r) => r.member_id === me.id)), [regT.rows, me.id])
  const tourList = useMemo(() => shiftTours(shifts, regs, []), [shifts, regs])
  const tours = useMemo(() => ({ ...autoLayovers(tourList, tourKey), ...(s?.tours || {}) }), [tourList, s])
  const months = useMemo(() => paidByMonth(tourList, ot.rows.filter((r) => r.member_id === me.id), tours, duties), [tourList, ot.rows, tours, me.id, duties])
  const t = today()
  const years = [...new Set(Object.keys(months).map((k) => k.slice(0, 4)))].sort().reverse()
  const [yearPick, setYear] = useState(null)
  const year = yearPick && years.includes(yearPick) ? yearPick : years[0]
  if (!year) return <p className="muted">Inga jobbpass i schemat ännu.</p>
  const keys = Object.keys(months).filter((k) => k.startsWith(year)).sort()
  const tot = sumMonths(keys.map((k) => months[k]))
  const snitt = TURSNITT_MONTH * keys.length
  const max = Math.max(TURSNITT_MONTH, ...keys.map((k) => months[k].paid))
  const noReg = tot.shifts - tot.register
  return (
    <div>
      {years.length > 1 && (
        <div className="seg mb small-seg">
          {years.map((y) => <button key={y} className={y === year ? 'active' : ''} onClick={() => setYear(y)}>{y}</button>)}
        </div>
      )}
      <div className="stat-tiles">
        <div className="stat-tile"><strong>{h1(tot.paid)}</strong><span>betald tid {year}</span></div>
        <div className="stat-tile"><strong className={tot.paid < snitt ? 'error' : ''}>{diff(tot.paid - snitt)}</strong><span>mot tursnittet</span></div>
        <div className="stat-tile"><strong>{pct(tot.kvartsPaid, tot.paid)}</strong><span>kvartstid</span></div>
      </div>
      <div className="card mt stack">
        <div className="row between"><span className="muted">Ordinarie tid</span><span>{h1(tot.ordinary)}</span></div>
        <div className="row between"><span className="muted">Varav kvartstid (¼ av {h1(tot.kvartsClock)})</span><span>{h1(tot.kvartsPaid)}</span></div>
        <div className="row between"><span className="muted">Övertid</span><span>{h1(tot.ot)}</span></div>
        <div className="row between"><strong>Betald tid</strong><strong>{h1(tot.paid)}</strong></div>
        <div className="row between"><span className="muted">Tursnitt {keys.length} mån × 144 h</span><span>{h1(snitt)}</span></div>
        <div className="row between"><span className="muted">Snitt per arbetsdag, {tot.days} dagar (tursnitt {hm(TURSNITT_DAY)})</span><span className="nowrap">{tot.days ? hm(tot.paid / tot.days) : '–'}</span></div>
      </div>

      <div className="card mt">
        <strong>Per månad</strong>
        <div className="work-months mt">
          {keys.map((k) => {
            const x = months[k]
            return (
              <div key={k} className="work-month">
                <div className="row between"><span>{monthLong(k)}{k === t.slice(0, 7) ? <span className="muted small"> hittills + planerat</span> : null}</span><strong>{h1(x.paid)}</strong></div>
                <span className="work-track" aria-hidden="true">
                  <i className="work-ord" style={{ width: `${((x.ordinary - x.kvartsPaid) / max) * 100}%` }} />
                  <i className="work-kv" style={{ width: `${(x.kvartsPaid / max) * 100}%` }} />
                  <i className="work-ot" style={{ width: `${(x.ot / max) * 100}%` }} />
                  <b style={{ left: `${(TURSNITT_MONTH / max) * 100}%` }} />
                </span>
                <span className="muted small">{diff(x.paid - TURSNITT_MONTH)} mot 144 h · kvartstid {pct(x.kvartsPaid, x.paid)}{x.ot ? ` · övertid ${h1(x.ot)}` : ''}</span>
              </div>
            )
          })}
        </div>
        <div className="row work-legend muted small mt"><span><i className="work-ord" /> ordinarie</span><span><i className="work-kv" /> kvartstid</span><span><i className="work-ot" /> övertid</span><span><b /> 144 h</span></div>
      </div>
      <p className="muted small mt">
        Räknat från dina planerade tjänster i IVU (eller kalendern där IVU saknas) och övertiden. Kvartstid betalas med ¼ och obetald tid räknas inte.
        {tot.other > 0 && ` ${tot.other} andra tjänster (t.ex. utbildning) räknas med sina tider.`}
        {tot.absent > 0 && ` ${tot.absent} heldagar borta räknas inte.`}
        {noReg > 0 && ` ${noReg} av ${tot.shifts} pass har varken IVU eller turregister, så kvartstid räknas där bara för överliggningar.`}
        {tot.unsure > 0 && ` ${tot.unsure} överliggningar saknar turtider och räknas med vila 22–06.`}
      </p>
    </div>
  )
}
