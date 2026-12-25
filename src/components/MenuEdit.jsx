import { PAGES, LOCKED, BAR_SIZE, SUBS, HUBS, resolveMenu, partLabel } from '../lib/menu'
import Icon from './Icon'

// Anpassa menyn: dölj sidor och delar man inte använder och flytta sidorna. De fem första hamnar i bottenmenyn.
export default function MenuEdit({ menu, onChange }) {
  const { order, hidden } = resolveMenu(menu)
  const save = (o, h) => onChange({ order: o, hidden: h })
  const move = (id, dir) => {
    const i = order.indexOf(id), j = i + dir
    if (j < 0 || j >= order.length) return
    const next = [...order]; [next[i], next[j]] = [next[j], next[i]]
    save(next, hidden)
  }
  const toggle = (id) => save(order, hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id])
  // Undersidor till en del (t.ex. Ekonomi → Övertid). Den sista synliga går inte att bocka ur.
  const subs = (id) => SUBS[id] && !hidden.includes(id) && SUBS[id].map(([sid, label, note]) => {
    const key = `${id}.${sid}`
    const subOff = hidden.includes(key)
    const lastOn = !subOff && SUBS[id].filter(([x]) => !hidden.includes(`${id}.${x}`)).length === 1
    return (
      <label key={key} className={`row menu-sub ${subOff ? 'menu-off' : ''}`}>
        <input type="checkbox" checked={!subOff} disabled={lastOn} onChange={() => toggle(key)} />
        <span>{label}{note && <span className="muted small"> {note}</span>}</span>
      </label>
    )
  })
  let shownN = 0
  return (
    <section>
      <h2>Anpassa menyn</h2>
      <p className="muted small">De {BAR_SIZE} första som visas hamnar i bottenmenyn, resten under Mer. Bocka ur sidor och delar av sidor du inte använder. Gäller bara dig.</p>
      <ul className="list menu-edit">
        {order.map((id, i) => {
          const p = PAGES.find((x) => x.id === id)
          const off = hidden.includes(id)
          const n = off ? null : ++shownN
          // Delar på en samlingssida (sidans egen del, t.ex. Kalender i Kalender, döljs med sidan)
          const parts = (HUBS[id] || []).map(([pid]) => pid).filter((pid) => pid !== id)
          const partsOn = parts.filter((pid) => !hidden.includes(pid))
          return [
            n === BAR_SIZE + 1 && <li key="div" className="menu-div muted small">Under Mer</li>,
            n === 1 && <li key="bar" className="menu-div muted small">Bottenmenyn</li>,
            <li key={id} className={`row ${off ? 'menu-off' : ''}`}>
              <label className="row grow">
                <input type="checkbox" checked={!off} disabled={LOCKED.includes(id)} onChange={() => toggle(id)} />
                <Icon name={p.icon} /> {p.label}
              </label>
              <span className="fold-arrows">
                <button className="icon-btn" onClick={() => move(id, -1)} disabled={i === 0} aria-label={`Flytta upp ${p.label}`}>↑</button>
                <button className="icon-btn" onClick={() => move(id, 1)} disabled={i === order.length - 1} aria-label={`Flytta ner ${p.label}`}>↓</button>
              </span>
            </li>,
            !off && (SUBS[id] || parts.length > 0) && (
              <li key={id + '-subs'} className="menu-subs">
                {subs(id)}
                {parts.map((pid) => {
                  const partOff = hidden.includes(pid)
                  // Barnet och Pengar & bil har ingen egen del: den sista delen går inte att bocka ur
                  const lastOn = !partOff && !HUBS[id].some(([x]) => x === id) && partsOn.length === 1
                  return [
                    <label key={pid} className={`row menu-sub ${partOff ? 'menu-off' : ''}`}>
                      <input type="checkbox" checked={!partOff} disabled={lastOn} onChange={() => toggle(pid)} />
                      <strong>{partLabel(pid)}</strong>
                    </label>,
                    SUBS[pid] && !partOff && <div key={pid + '-subs'} className="menu-subs menu-subs-2">{subs(pid)}</div>
                  ]
                })}
              </li>
            )
          ]
        })}
        <li className="menu-div muted small">Idag</li>
        <li className={`row ${hidden.includes('review') ? 'menu-off' : ''}`}>
          <label className="row grow">
            <input type="checkbox" checked={!hidden.includes('review')} onChange={() => toggle('review')} />
            <span>Planera veckan<span className="muted small"> · kortet på söndagar</span></span>
          </label>
        </li>
      </ul>
      {hidden.length > 0 && <p className="muted small mt">Dolt för dig: {hidden.map((k) => { const [p, sid] = k.split('.'); return sid ? `${partLabel(p)} → ${SUBS[p]?.find(([x]) => x === sid)?.[1] || sid}` : p === 'review' ? 'Planera veckan' : partLabel(p) }).filter((x) => x !== 'kitchen').join(', ')}. Det som hör till dolda delar syns inte heller på Idag, i kalendern eller i notiser.</p>}
      <button className="link small mt" onClick={() => onChange(null)}>Återställ standardmenyn</button>
    </section>
  )
}
