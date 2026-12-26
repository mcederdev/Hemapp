import { useRef } from 'react'
import { HUBS } from '../lib/menu'

// Samlingssida: flera delar (t.ex. Medicin, VAB) som flikar högst upp på samma sida.
// Flikarna ser ut som sidans rubrik, så att det inte blir två rader med knappar ovanpå varandra
// när delen själv har egna flikar. Innehållet glider in från det håll man bytte åt.
export default function Hub({ hub, part, parts, onPart, children }) {
  const prev = useRef(part)
  const dir = parts.indexOf(part) < parts.indexOf(prev.current) ? 'from-left' : 'from-right'
  if (prev.current !== part) prev.current = part
  const label = (id) => HUBS[hub].find(([x]) => x === id)?.[1] || id
  return (
    <div className="hub">
      {parts.length > 1 && (
        <div className="hub-tabs" role="tablist">
          {parts.map((id) => (
            <button key={id} role="tab" aria-selected={id === part} className={id === part ? 'active' : ''} onClick={() => id !== part && onPart(id)}>{label(id)}</button>
          ))}
        </div>
      )}
      <div key={part} className={`hub-body ${parts.length > 1 ? 'in-hub' : ''} ${dir}`}>{children}</div>
    </div>
  )
}
