import { useEffect, useRef, useState } from 'react'
import { onUndo, takeBack, UNDO_MS } from '../lib/undo'

// "✓ Sparat" längst ner: bocken ritas och pulserar en gång, rutan avtäcks från vänster.
// Visas när ett formulär i en popup har sparats (se Sheet) eller när confirmSaved() anropas.
export function SavedPulse() {
  const [msg, setMsg] = useState(null)
  const timer = useRef(null)
  useEffect(() => {
    const on = (e) => {
      clearTimeout(timer.current)
      setMsg({ text: e.detail || 'Sparat', n: Date.now() })
      timer.current = setTimeout(() => setMsg(null), 1600)
    }
    window.addEventListener('hem:saved', on)
    return () => { window.removeEventListener('hem:saved', on); clearTimeout(timer.current) }
  }, [])
  return (
    <div className="saved-pulse-wrap" aria-live="polite">
      {msg && (
        <div key={msg.n} className="saved-pulse">
          <svg className="sp-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          {msg.text}
        </div>
      )}
    </div>
  )
}

// "Mjölk är borttagen · Ångra" längst ner i några sekunder. Strecket visar hur länge det går att ångra.
export function UndoToast() {
  const [x, setX] = useState(null)
  useEffect(() => onUndo(setX), [])
  return (
    <div className="undo-wrap" aria-live="polite">
      {x && (
        <div key={x.id} className="undo-toast" style={{ '--ms': `${UNDO_MS}ms` }}>
          <span className="undo-text">{x.text}</span>
          <button type="button" onClick={takeBack}>Ångra</button>
        </div>
      )}
    </div>
  )
}

// Grå platshållare medan en sida laddas, så att något syns direkt i stället för texten "Laddar…"
export function Skeleton({ rows = 4, full = false }) {
  return (
    <div className={`skeleton ${full ? 'full' : ''}`} role="status" aria-label="Laddar">
      <div className="sk sk-title" />
      {Array.from({ length: rows }, (_, i) => <div key={i} className="sk sk-row" style={{ width: `${92 - (i % 3) * 14}%` }} />)}
    </div>
  )
}
