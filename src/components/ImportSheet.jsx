import { useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useTable } from '../useTable'
import { KEEP_DAYS } from '../lib/fetchRows'
import { parseIcs, planImport } from '../lib/ics'
import { guessCategory } from '../lib/categories'
import { importWarnings } from '../lib/pickup'
import { errorText } from '../lib/errors'
import { confirmSaved } from '../lib/motion'
import { today, prettyDay, dayOf } from '../lib/dates'
import MemberPicker from './MemberPicker'
import Sheet from './Sheet'

const MEMBER = 'importMember'
const lastMember = () => { try { return localStorage.getItem(MEMBER) || null } catch { return null } }
const when = (r) => `${prettyDay(dayOf(r.starts_at))}${r.all_day ? '' : ` ${new Date(r.starts_at).toTimeString().slice(0, 5)}${r.ends_at ? `–${new Date(r.ends_at).toTimeString().slice(0, 5)}` : ''}`}`
const count = (n) => `${n} ${n === 1 ? 'händelse' : 'händelser'}`

// Importera en .ics-fil: välj person och fil, se vad som ändras och spara sedan. Inget sparas förrän man tryckt på Importera.
// Det som är äldre än kalendern i appen (KEEP_DAYS) hoppas över, annars ser det ut som nytt
const recent = (e) => e.rrule || +(e.end || e.start) > Date.now() - KEEP_DAYS * 86400000
export default function ImportSheet({ householdId, events, members, people, me, rules, custody, household, onClose }) {
  const pickups = useTable('pickups', householdId, 'day')
  const vab = useTable('vab_days', householdId, 'day')
  const [member, setMember0] = useState(() => { const id = lastMember(); return members.some((m) => m.id === id) ? id : null })
  const setMember = (id) => { setMember0(id); try { localStorage.setItem(MEMBER, id || '') } catch { /* */ } }
  const [file, setFile] = useState(null) // { name, parsed }
  const [msg, setMsg] = useState('')
  const [takeNames, setTakeNames] = useState(false)
  const [drop, setDrop] = useState(true)
  const [busy, setBusy] = useState(false)

  const choose = async (e) => {
    const f = e.target.files[0]
    // Nollställs direkt, så att samma fil går att välja en gång till
    const text = f && (await f.text())
    e.target.value = ''
    if (!f) return
    const parsed = parseIcs(text)
    setMsg(parsed.length ? '' : `Hittade inga händelser i ${f.name}. Kontrollera att det är en kalenderfil (.ics).`)
    setFile(parsed.length ? { name: f.name, parsed } : null)
  }

  const plan = useMemo(() => file && planImport(file.parsed.filter(recent), events.rows, { householdId, memberId: member, takeNames, categoryOf: (t) => guessCategory(t, rules) }), [file, events.rows, member, takeNames])
  // Schemakoll: lämningar, hämtningar och byten som krockar med det nya schemat men inte med det gamla
  const clashes = useMemo(() => {
    if (!plan) return []
    const kids = members.filter((m) => m.role === 'child')
    const parents = members.filter((m) => m.role !== 'child' && m.household_id === householdId)
    return importWarnings({ existing: events.rows, plan, drop, kids, parents, pickups: pickups.rows, pattern: household?.pickup_pattern, vab: vab.rows, custody, me, from: today(), nameOf: (id) => (people || members).find((m) => m.id === id)?.name || 'Någon' })
  }, [plan, drop, pickups.rows, vab.rows, custody, household?.pickup_pattern])

  const nothing = plan && !plan.rows.length && !(drop && plan.removed.length)
  const save = async () => {
    setBusy(true); setMsg('')
    let error = null
    if (plan.rows.length) ({ error } = await supabase.from('events').upsert(plan.rows, { onConflict: 'household_id,ics_uid' }))
    if (!error && drop && plan.removed.length) ({ error } = await supabase.from('events').delete().in('id', plan.removed.map((x) => x.id)))
    setBusy(false)
    events.reload()
    if (error) return setMsg(errorText(error))
    onClose()
    confirmSaved('Schemat är importerat')
  }

  return (
    <Sheet title="Importera schema" onClose={onClose}>
      <div className="stack">
        <label className="field"><span className="muted small">Vems schema är det?</span>
          <MemberPicker members={members} value={member} onChange={setMember} emptyLabel="Gäller hela familjen" /></label>
        <label className={`button wide ${file ? '' : 'primary'}`}>{file ? `📄 ${file.name} · byt fil` : 'Välj fil'}
          <input type="file" accept=".ics,text/calendar" onChange={choose} hidden /></label>
        {!file && !msg && <p className="muted small">Till exempel arbetsschemat, skolans kalender eller en export från en annan kalender (.ics). Du får se vad som ändras innan något sparas.</p>}
        {msg && <p className="error small">{msg}</p>}
        {plan && (
          <>
            <Group title={`${count(plan.added.length)} ${plan.added.length === 1 ? 'är ny' : 'är nya'}`} rows={plan.added} line={(r) => <>{when(r)} {r.title}</>} />
            <Group title={`${count(plan.changed.length)} ändras`} rows={plan.changed} line={(r) => <>{r.was.title !== r.title && <s className="muted">{r.was.title} </s>}{r.title}: {when(r.was) !== when(r) && <s className="muted">{when(r.was)}</s>} {when(r)}</>} open />
            {plan.renamed.length > 0 && (
              <div className="stack">
                <strong className="small">{count(plan.renamed.length)} heter något annat i filen</strong>
                <ul className="list flush small">{plan.renamed.slice(0, 5).map((r, i) => <li key={i}><span>{r.old} <span className="muted">heter {r.title} i filen</span></span></li>)}</ul>
                <div className="seg"><button type="button" className={takeNames ? '' : 'active'} onClick={() => setTakeNames(false)}>Behåll våra namn</button><button type="button" className={takeNames ? 'active' : ''} onClick={() => setTakeNames(true)}>Ta filens namn</button></div>
              </div>
            )}
            <Group title={`${count(plan.removed.length)} finns inte längre i filen`} rows={plan.removed} line={(r) => <>{when(r)} {r.title}</>} open>
              <label className="row small"><input type="checkbox" checked={drop} onChange={(e) => setDrop(e.target.checked)} /> Ta bort dem. Övertid du fyllt i sparas ändå.</label>
            </Group>
            {plan.unchanged > 0 && <p className="muted small">{count(plan.unchanged)} är redan {plan.unchanged === 1 ? 'inlagd' : 'inlagda'} och ändras inte.</p>}
            {clashes.length > 0 && (
              <div className="card compact">
                <strong className="small">⚠️ Krockar med det nya schemat</strong>
                {clashes.slice(0, 12).map((c, i) => <p key={i} className="warn-line">{prettyDay(c.day)}: {c.text}</p>)}
                {clashes.length > 12 && <p className="muted small">och {clashes.length - 12} till. Alla syns under Lämna och hämta.</p>}
              </div>
            )}
            {nothing ? <button className="primary" onClick={onClose}>Allt är redan inlagt, stäng</button>
              : <button className="primary" onClick={save} disabled={busy}>{busy ? 'Sparar…' : 'Importera'}</button>}
          </>
        )}
      </div>
    </Sheet>
  )
}

function Group({ title, rows, line, children, open = false }) {
  if (!rows.length) return null
  return (
    <details className="small" open={open}>
      <summary><strong>{title}</strong></summary>
      <ul className="list flush">{rows.slice(0, 30).map((r) => <li key={r.ics_uid + r.starts_at}><span>{line(r)}</span></li>)}</ul>
      {rows.length > 30 && <p className="muted small">och {rows.length - 30} till</p>}
      {children}
    </details>
  )
}
