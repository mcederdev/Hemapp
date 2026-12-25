// Ångra i stället för "Är du säker?". Det man tar bort döljs direkt, men skickas till servern först
// när tiden att ångra är slut. Stängs appen innan dess läggs borttagningen i kön, så att den ändå blir av.
export const UNDO_MS = 6000

let current = null // { id, text, undo, commit, timer }
const listeners = new Set()
const tell = () => { const v = current && { id: current.id, text: current.text }; for (const f of listeners) f(v) }
export const onUndo = (f) => { listeners.add(f); return () => listeners.delete(f) }

// text: "Mjölk är borttagen". undo ångrar, commit gör det på riktigt (behövs inte om det redan är gjort)
export function offerUndo(text, undo, commit = null) {
  finishUndo()
  const x = { id: Math.random().toString(36).slice(2), text, undo, commit }
  x.timer = setTimeout(() => { if (current === x) finishUndo() }, UNDO_MS)
  current = x
  tell()
}
export function takeBack() {
  if (!current) return
  const x = current
  clearTimeout(x.timer); current = null; tell()
  x.undo()
}
// Gör klart det som väntar. closing = appen läggs undan, då ska det gå via kön
export function finishUndo(closing = false) {
  if (!current) return
  const x = current
  clearTimeout(x.timer); current = null; tell()
  x.commit?.(closing)
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') finishUndo(true) })
  window.addEventListener('pagehide', () => finishUndo(true))
}
