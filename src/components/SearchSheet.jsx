import { useMemo, useState } from 'react'
import { useTable } from '../useTable'
import { dishList } from '../lib/defaults'
import { searchAll } from '../lib/search'
import { has049 } from '../lib/features'
import { CAR_KINDS } from '../lib/car'
import { shows } from '../lib/menu'
import Icon from './Icon'
import Sheet from './Sheet'

const carKind = (id) => CAR_KINDS.find((k) => k.id === id)?.label

// Sök i allt. Tabellerna läses först när rutan öppnas.
export default function SearchSheet({ householdId, people, guests, household, go, onClose }) {
  const [q, setQ] = useState('')
  const T = (table, order) => useTable(table, householdId, order).rows
  const cars = T('cars')
  const src = {
    events: T('events', 'starts_at'), items: T('shopping_items'), lists: T('shopping_lists'), pantry: T('pantry_items', 'best_before'), chores: T('chores'), meals: T('meal_plan', 'day'),
    notes: T('notes'), messages: T('messages', 'created_at'), bills: T('bills'), reminders: T('reminders', 'due_date'), birthdays: T('birthdays'), meds: T('medicines'),
    info: useTable('child_info', has049(household) ? householdId : null).rows,
    costs: useTable('car_costs', householdId, 'day', ['car_id', cars[0]?.id || null]).rows.map((c) => ({ ...c, kind_label: carKind(c.kind) })),
    dishes: dishList(T('dishes'), household?.hidden_dishes)
  }
  const names = Object.fromEntries([...(people || []), ...(guests || [])].map((p) => [p.id, p.name]))
  const groups = useMemo(() => searchAll(q, src, { nameOf: (id) => names[id] || '', shows }), [q, ...Object.values(src).slice(0, -1)])
  const open = (page, r) => {
    try {
      if (page === 'calendar') sessionStorage.setItem('calDay', r.day)
      if (r.view) sessionStorage.setItem('shopView', r.view)
    } catch { /* privat läge */ }
    onClose(); go(page)
  }
  return (
    <Sheet title="Sök" onClose={onClose} tall>
      <input type="search" className="search-field" placeholder="Händelser, varor, rätter, meddelanden…" aria-label="Sök i hela appen" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" autoFocus autoComplete="off" />
      {q.trim().length < 2 && <p className="muted small mt">Skriv minst två bokstäver.</p>}
      {q.trim().length >= 2 && groups.length === 0 && <p className="muted mt">Hittade inget om "{q.trim()}".</p>}
      {groups.map((g) => (
        <div key={g.label}>
          <h4 className="day">{g.label}</h4>
          <ul className="list">
            {g.rows.map((r) => <li key={r.id} className="tap" onClick={() => open(g.page, r)}><span className="search-hit"><span>{r.title}</span>{r.sub && <span className="muted small">{r.sub}</span>}</span><Icon name="chevron" size={16} className="muted" /></li>)}
            {g.total > g.rows.length && <li className="tap muted small" onClick={() => open(g.page, g.rows[0])}>och {g.total - g.rows.length} till</li>}
          </ul>
        </div>
      ))}
    </Sheet>
  )
}
