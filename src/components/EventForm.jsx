import { useState } from 'react'
import { CATEGORIES, guessCategory } from '../lib/categories'
import { newEvent, oneOccurrence, wholeEvent, fromHere, isFirst, formFromEvent, REPEAT_KEEP } from '../lib/eventForm'
import { prettyDay, iso, addDays, parseDay } from '../lib/dates'
import { describe } from './EventRow'
import MemberPicker from './MemberPicker'
import Sheet from './Sheet'

const REPEATS = [
  { v: '', label: 'Upprepa inte' }, { v: 'daily', label: 'Varje dag' }, { v: 'weekdays', label: 'Vardagar (mån–fre)' }, { v: 'weekdays2', label: 'Vardagar varannan vecka' }, { v: 'weekly', label: 'Varje vecka' },
  { v: 'biweekly', label: 'Varannan vecka' }, { v: 'monthly', label: 'Varje månad' }, { v: 'yearly', label: 'Varje år' }
]
const REMIND = [{ v: 0, label: 'Ingen påminnelse' }, { v: 15, label: '15 min innan' }, { v: 30, label: '30 min innan' }, { v: 60, label: '1 timme innan' }, { v: 120, label: '2 timmar innan' }]

// Samma ruta för ny och befintlig händelse. occ = tillfället som ändras, annars skapas en ny på dagen date.
export default function EventForm({ events, members, rules, occ = null, date, onClose, onSaved }) {
  const [form, setForm] = useState(() => (occ ? formFromEvent(occ) : { title: '', date, time: '', endTime: '', days: 0, member: null, location: '', repeat: '', until: '', remind: 30, category: '', catTouched: false }))
  const [scope, setScope] = useState('one') // one | next (den här och framtida) | all
  const [saving, setSaving] = useState(false)
  const series = !!occ?.rrule
  const one = series && scope === 'one'
  const set = (v) => setForm((f) => ({ ...f, ...v }))
  // Ett eget antal minuter (t.ex. från en import) ska inte försvinna ur listan
  const lastDay = form.date ? addDays(form.date, form.days) : ''
  const remind = REMIND.some((r) => r.v === Number(form.remind)) ? REMIND : [...REMIND, { v: form.remind, label: `${form.remind} min innan` }]

  const store = async () => {
    if (!occ) return events.insert(newEvent(form))
    if (one) {
      // Kopian sparas först, så att tillfället aldrig försvinner om något går fel
      return (await events.insert(oneOccurrence(occ, form))) && events.update(occ.id, { exdates: [...(occ.exdates || []), occ.start.toISOString()] })
    }
    if (series && scope === 'next' && !isFirst(occ)) {
      const { old, fresh } = fromHere(occ, form)
      return (await events.insert(fresh)) && events.update(occ.id, old)
    }
    return events.update(occ.id, wholeEvent(occ, form))
  }
  const save = async (e) => {
    e.preventDefault()
    if (!form.title.trim() || saving) return
    // Rutan stängs först när det är sparat, så att inget man skrivit går förlorat om något går fel
    setSaving(true)
    const ok = await store()
    setSaving(false)
    if (!ok) return
    onClose()
    onSaved?.(form.date)
  }

  return (
    <Sheet title={occ ? 'Ändra händelse' : 'Ny händelse'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        {series && (
          <div className="seg" role="group" aria-label="Vad ska ändras?">
            <button type="button" className={one ? 'active' : ''} aria-pressed={one} onClick={() => setScope('one')}>Bara {isFirst(occ) ? prettyDay(iso(occ.start)) : prettyDay(iso(occ.start)).replace(/^\S+ /, '')}</button>
            {!isFirst(occ) && <button type="button" className={scope === 'next' ? 'active' : ''} aria-pressed={scope === 'next'} onClick={() => setScope('next')}>Den och framtida</button>}
            <button type="button" className={scope === 'all' ? 'active' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Alla</button>
          </div>
        )}
        <input placeholder="Vad händer?" aria-label="Vad händer?" value={form.title} onChange={(e) => set({ title: e.target.value, category: form.catTouched ? form.category : guessCategory(e.target.value, rules) || '' })} autoFocus={!occ} />
        <CategoryChips value={form.category} onChange={(c) => set({ category: c, catTouched: true })} />
        <div className="row">
          <label className="field"><span className="muted small">{form.days > 0 ? 'Från' : 'Datum'}</span><input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} required /></label>
          {/* Slutdagen följer med när startdagen ändras */}
          {form.days > 0 && <label className="field"><span className="muted small">Till och med</span><input type="date" value={lastDay} min={form.date} onChange={(e) => e.target.value && set({ days: Math.max(0, Math.round((parseDay(e.target.value) - parseDay(form.date)) / 86400000)) })} /></label>}
        </div>
        <button type="button" className="link small more-days" onClick={() => set({ days: form.days > 0 ? 0 : 1 })}>{form.days > 0 ? 'Bara en dag' : '+ Flera dagar'}</button>
        <div className="row">
          <label className="field"><span className="muted small">Start</span><input type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} /></label>
          <label className="field"><span className="muted small">Slut</span><input type="time" value={form.endTime} onChange={(e) => set({ endTime: e.target.value })} /></label>
        </div>
        <p className="muted small">{!form.days && form.time && form.endTime && form.endTime < form.time ? 'Slutar nästa dag.' : form.days > 0 && form.time ? `Slutar ${prettyDay(lastDay)}${form.endTime ? ` kl ${form.endTime}` : ''}.` : 'Lämna tiden tom för en heldagshändelse.'}</p>
        <div className="row">
          <MemberPicker members={members} value={form.member} onChange={(m) => set({ member: m })} emptyLabel="Hela familjen" />
          <input placeholder="Plats" aria-label="Plats" value={form.location} onChange={(e) => set({ location: e.target.value })} />
        </div>
        {!one && (
          <div className="row">
            <select value={form.repeat} aria-label="Upprepning" onChange={(e) => set({ repeat: e.target.value })}>
              {form.repeat === REPEAT_KEEP || (occ && formFromEvent(occ).repeat === REPEAT_KEEP) ? <option value={REPEAT_KEEP}>Som nu: {describe(occ.rrule)}</option> : null}
              {REPEATS.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
            </select>
            {form.repeat && form.repeat !== REPEAT_KEEP && <label className="field"><span className="muted small">Slutar (valfritt)</span><input type="date" value={form.until} min={form.date} onChange={(e) => set({ until: e.target.value })} /></label>}
          </div>
        )}
        {form.time && <select value={form.remind} aria-label="Påminnelse" onChange={(e) => set({ remind: e.target.value })}>{remind.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}</select>}
        <button className="primary" disabled={saving}>{saving ? 'Sparar…' : 'Spara'}</button>
      </form>
    </Sheet>
  )
}

export function CategoryChips({ value, onChange }) {
  return (
    <div className="chips">
      {CATEGORIES.map((c) => (
        <button type="button" key={c.id} className={`chip ${value === c.id ? 'on' : ''}`} onClick={() => onChange(value === c.id ? '' : c.id)}>{c.emoji} {c.label}</button>
      ))}
    </div>
  )
}
