import { useState } from 'react'
import { useTable } from '../useTable'
import { dayOf, prettyDay } from '../lib/dates'
import { has049 } from '../lib/features'
import { INFO_KINDS, INFO_IDEAS, phoneIn } from '../lib/childInfo'
import { MemberTag } from './MemberPicker'
import Sheet, { Fab } from './Sheet'
import Hint from './Hint'

// Infobank om barnet: allergier, storlekar, skolan och viktiga nummer på ett ställe
export default function ChildInfo({ householdId, members, household, linked, custody }) {
  const ready = has049(household)
  const info = useTable('child_info', ready ? householdId : null)
  const kids = members.filter((m) => m.role === 'child')
  const [kidId, setKidId] = useState(null)
  const [form, setForm] = useState(null) // { id?, kind, title, value, shared }
  const kid = kids.find((k) => k.id === kidId) || kids[0]
  if (!kid) return <section><h2 className="page-title">Om barnet</h2><p className="muted">Lägg till ett barn under Familj först.</p></section>
  const rows = info.rows.filter((r) => r.child_id === kid.id)
  // Delning är bara aktuellt för barn som också bor i ett annat hem i appen
  const otherHome = kid.household_id !== householdId || (custody || []).some((c) => c.child_id === kid.id && c.link_id) ? linked?.households?.[0] : null
  const have = new Set(rows.map((r) => r.title.toLowerCase()))
  const ideas = INFO_IDEAS.filter(([, title]) => !have.has(title.toLowerCase()))
  const save = async (e) => {
    e.preventDefault()
    if (!form.title.trim()) return
    const v = { kind: form.kind, title: form.title.trim(), value: form.value.trim(), shared: form.shared, updated_at: new Date().toISOString() }
    if (await (form.id ? info.update(form.id, v) : info.insert({ child_id: kid.id, ...v }))) setForm(null)
  }
  const start = (kind = 'other', title = '') => setForm({ kind, title, value: '', shared: true })
  return (
    <section>
      <h2 className="page-title">Om barnet</h2>
      {kids.length > 1 && <div className="seg mb">{kids.map((k) => <button key={k.id} className={k.id === kid.id ? 'active' : ''} onClick={() => setKidId(k.id)}>{k.name}</button>)}</div>}
      {kids.length === 1 && <div className="row mb"><MemberTag member={kid} size={30} /><strong>{kid.name}</strong></div>}
      {!ready && <p className="muted">Sidan går att använda när databasen är uppdaterad (049).</p>}
      <Hint id="childinfo">Samla sådant ni annars letar efter: allergier, storlekar, skolans nummer. {otherHome ? `Det som är delat ser ni och ${otherHome.name}, båda kan ändra.` : 'Det syns för er i familjen, inte för gäster.'} Skriv inte koder eller lösenord här.</Hint>
      {INFO_KINDS.map(([kind, label, icon]) => {
        const list = rows.filter((r) => r.kind === kind).sort((a, b) => a.title.localeCompare(b.title, 'sv'))
        if (!list.length) return null
        return (
          <div key={kind}>
            <h4 className="day">{icon} {label}</h4>
            <ul className="list">
              {list.map((r) => {
                const tel = phoneIn(r.value)
                return (
                  <li key={r.id}>
                    <span className="tap grow" onClick={() => setForm({ id: r.id, kind: r.kind, title: r.title, value: r.value, shared: r.shared, own: r.household_id === householdId })}>
                      <span className="muted small">{r.title}{!r.shared && otherHome ? ' · bara hos oss' : ''}</span>
                      <div className="info-value">{r.value || '–'}</div>
                      {/* Storlekar blir gamla, därför står det när de skrevs in */}
                      {kind === 'size' && r.updated_at && <div className="muted small">Ändrad {prettyDay(dayOf(r.updated_at))}</div>}
                    </span>
                    {tel && <a className="button chip" href={`tel:${tel}`} aria-label={`Ring ${r.title}`}>📞 Ring</a>}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
      {ready && !info.loading && ideas.length > 0 && (
        <>
          <p className="muted small mt">Förslag, tryck för att fylla i</p>
          <div className="chips">{ideas.slice(0, 8).map(([kind, title]) => <button key={title} className="chip" onClick={() => start(kind, title)}>+ {title}</button>)}</div>
        </>
      )}
      {ready && <Fab onClick={() => start()} label="Lägg till uppgift" />}
      {form && (
        <Sheet title={form.id ? 'Ändra uppgift' : `Om ${kid.name}`} onClose={() => setForm(null)}>
          <form className="stack" onSubmit={save}>
            <div className="chips">{INFO_KINDS.map(([k, label]) => <button type="button" key={k} className={`chip ${form.kind === k ? 'on' : ''}`} onClick={() => setForm({ ...form, kind: k })}>{label}</button>)}</div>
            <input placeholder="Vad? T.ex. Skostorlek" aria-label="Vad" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required autoFocus={!form.title} />
            <textarea className="ta" rows={3} placeholder="Uppgiften, t.ex. 34" aria-label="Uppgift" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} autoFocus={!!form.title && !form.id} />
            {otherHome && form.own !== false && <label className="check"><input type="checkbox" checked={form.shared} onChange={(e) => setForm({ ...form, shared: e.target.checked })} /><span>Visa också för {otherHome.name}</span></label>}
            <button className="primary">Spara</button>
            {form.id && <button type="button" className="danger" onClick={() => { info.drop(form.id, `${form.title} är borttagen`); setForm(null) }}>Ta bort</button>}
          </form>
        </Sheet>
      )}
    </section>
  )
}
