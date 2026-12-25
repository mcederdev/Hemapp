import { useState } from 'react'

const key = (id) => `hint:${id}`
const seen = (id) => { try { return !!localStorage.getItem(key(id)) } catch { return false } }

// Längre förklaring: visas i sin helhet första gången, därefter bakom ett litet frågetecken.
export default function Hint({ id, children }) {
  const [first] = useState(() => !seen(id))
  const [open, setOpen] = useState(first)
  const close = () => { try { localStorage.setItem(key(id), '1') } catch { /* privat läge */ } setOpen(false) }
  if (!open) return <button type="button" className="hint-btn" aria-expanded="false" aria-label="Hur fungerar det?" onClick={() => setOpen(true)}>?</button>
  return (
    <div className="hint-box">
      <p className="muted small">{children}</p>
      <button type="button" className="link small" onClick={close}>{first ? 'Jag förstår' : 'Dölj'}</button>
    </div>
  )
}
