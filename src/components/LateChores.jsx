import { useState } from 'react'
import { today, addDays, prettyDay } from '../lib/dates'
import { nextChoreDue, staleChores } from '../lib/choreRules'
import { offerUndo } from '../lib/undo'
import { dropChore } from './Chores'
import { MemberTag } from './MemberPicker'
import Hint from './Hint'

const ages = (days) => (days === 1 ? '1 dag sen' : days < 14 ? `${days} dagar sen` : days < 60 ? `${Math.floor(days / 7)} veckor sen` : `${Math.floor(days / 30)} månader sen`)

// "Börja om" med sysslor som legat sena i mer än två veckor: ett beslut per syssla, sedan är listan aktuell igen
export default function LateChores({ chores, rows, byId, title = 'Börja om med gamla sysslor', days = 14 }) {
  const t = today()
  const [all, setAll] = useState(false)
  const old = staleChores(rows, t, days)
  if (!old.length) return null
  const move = (c, due, text) => {
    const was = c.due_date
    chores.update(c.id, { due_date: due })
    offerUndo(text, () => chores.update(c.id, { due_date: was }))
  }
  return (
    <div className="card stack late-chores">
      <div className="row between"><strong>{title}</strong><span className="count">{old.length}</span></div>
      {days === 14 && <Hint id="latechores">De här har legat i mer än två veckor. Bestäm vad ni vill göra med dem så blir listan aktuell igen.</Hint>}
      {(all ? old : old.slice(0, 3)).map((c) => {
        const next = c.repeat_unit && (!c.plan_id || c.fixed_day) ? nextChoreDue(c, t) : null
        return (
          <div key={c.id} className="late-chore">
            <div className="row"><span className="grow">{c.title} <span className="error small">{ages(Math.round((new Date(`${t}T12:00`) - new Date(`${c.due_date}T12:00`)) / 86400000))}</span></span><MemberTag member={byId[c.assigned_to]} size={22} /></div>
            <div className="chips">
              <button className="chip" onClick={() => move(c, t, `${c.title} ligger på idag`)}>Gör idag</button>
              <button className="chip" onClick={() => move(c, addDays(t, 7), `${c.title} är flyttad till ${prettyDay(addDays(t, 7))}`)}>Flytta en vecka</button>
              {/* En syssla som upprepas hoppar till nästa gång i stället för att försvinna för gott */}
              {next ? <button className="chip" onClick={() => move(c, next, `${c.title}: nästa gång ${prettyDay(next)}`)}>Hoppa över</button>
                : <button className="chip" onClick={() => dropChore(chores, c)}>Ta bort</button>}
            </div>
          </div>
        )
      })}
      {old.length > 3 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Visa färre' : `Visa ${old.length - 3} till`}</button>}
    </div>
  )
}
