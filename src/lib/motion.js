// Gemensamma rörelseregler för appen (UI/UX-principerna, dec 2026).
// Allt här hoppar över animationen när telefonen har "Reducera rörelse" påslaget.

// Snabb fjäderliknande kurva: kommer fram direkt, landar mjukt
export const SPRING = 'cubic-bezier(.2, .9, .25, 1.05)'
export const EASE_OUT = 'cubic-bezier(.2, .8, .2, 1)'

export function reducedMotion() {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

// Gummiband: ju längre förbi kanten, desto mindre följer det med (samma känsla som iOS)
export function rubber(d, dim = 300, c = 0.55) {
  const s = Math.sign(d), a = Math.abs(d)
  return s * (1 - 1 / ((a * c) / dim + 1)) * dim
}

// Kom ihåg vad man senast tryckte på, så att en popup kan växa fram ur just den raden/knappen
let lastTap = null
const ORIGIN = 'li, .card, .tl, .dc-ev, .dc-chip, .fab, .meal-card, .note, .note-mini, .routine, .kid-task, button'
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target?.closest?.(ORIGIN)
    lastTap = el ? { el, t: Date.now() } : null
  }, true)
}
export function tapOrigin(maxAge = 800) {
  if (!lastTap || Date.now() - lastTap.t > maxAge || !lastTap.el.isConnected) return null
  return lastTap.el
}

// Liten bekräftelse ("✓ Sparat") längst ner, se <SavedPulse /> i App
export function confirmSaved(text = 'Sparat') {
  try { window.dispatchEvent(new CustomEvent('hem:saved', { detail: text })) } catch { /* */ }
}

// Göm plusknappen när man rullar ner och visa den när man rullar upp. Högst upp på sidan syns den alltid.
export function hideFabOnScroll() {
  const b = document.body
  let last = window.scrollY
  b.classList.remove('fab-hidden')
  const on = () => {
    const y = Math.max(0, window.scrollY), d = y - last
    if (Math.abs(d) < 8 && y > 40) return
    last = y
    b.classList.toggle('fab-hidden', d > 0 && y > 40)
  }
  window.addEventListener('scroll', on, { passive: true })
  return () => { window.removeEventListener('scroll', on); b.classList.remove('fab-hidden') }
}
