import { useTable } from '../useTable'
import { addDays, parseDay, prettyDay, today } from '../lib/dates'
import { expandEvents } from '../lib/events'
import { handoverSummary } from '../lib/handover'
import { has049 } from '../lib/features'
import Sheet from './Sheet'

// Samma sammanfattning som i kvällsnotisen till det hem barnet kommer till. at = bytet { date, time }.
export function useHandover({ kid, household, fromHousehold, at }) {
  const hid = household?.id
  const meds = useTable('medicines', hid), vab = useTable('vab_days', hid, 'day'), pack = useTable('packing_items', hid), events = useTable('events', hid, 'starts_at')
  const info = useTable('child_info', has049(household) ? hid : null)
  const from = new Date(`${at.date}T${at.time}`), to = new Date(from); to.setDate(to.getDate() + 7)
  return {
    lines: handoverSummary({
      leave: at.date,
      meds: meds.rows.filter((m) => m.member_id === kid.id && m.household_id === fromHousehold),
      vab: vab.rows.filter((v) => v.child_id === kid.id && v.day >= addDays(at.date, -14) && v.day <= at.date),
      pack: pack.rows.filter((p) => p.child_id === kid.id && p.household_id === fromHousehold),
      events: expandEvents(events.rows.filter((e) => e.member_id === kid.id), parseDay(at.date), to).filter((e) => (e.all_day ? e.start >= parseDay(at.date) : e.start >= from))
    }),
    health: info.rows.filter((i) => i.child_id === kid.id && i.kind === 'health')
  }
}

export default function HandoverSheet({ kid, household, fromHousehold, at, toUs, other, onPack, onClose }) {
  const { lines, health } = useHandover({ kid, household, fromHousehold, at })
  return (
    <Sheet title={`Inför bytet ${at.date === today() ? 'idag' : prettyDay(at.date)} kl ${at.time}`} onClose={onClose}>
      <div className="stack">
        <p className="muted small">{toUs ? `${kid.name} kommer till er från ${other}.` : `${kid.name} åker till ${other}. De får samma sammanfattning kvällen före, om hemmen är kopplade.`}</p>
        {lines.length === 0 && health.length === 0 && <p className="muted">Inget särskilt inför det här bytet.</p>}
        <ul className="list">
          {lines.map((l) => <li key={l.id}><span className="grow"><span aria-hidden="true">{l.icon}</span> <strong>{l.label}</strong><div className="small">{l.text}</div></span></li>)}
          {health.map((h) => <li key={h.id}><span className="grow"><span aria-hidden="true">❗</span> <strong>{h.title}</strong><div className="small">{h.value}</div></span></li>)}
        </ul>
        {!toUs && <button onClick={onPack}>🎒 Öppna packlistan</button>}
      </div>
    </Sheet>
  )
}
