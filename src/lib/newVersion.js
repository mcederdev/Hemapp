// "Ny version finns": när en ny version tar över medan appen är öppen saknas de gamla filerna på servern.
// Då erbjuds en omladdning, i stället för att nästa sida man öppnar misslyckas.
let ready = false
const listeners = new Set()
const tell = () => { ready = true; for (const f of listeners) f() }
export const onNewVersion = (f) => { listeners.add(f); if (ready) f(); return () => listeners.delete(f) }
export const reloadNow = () => location.reload()

const TRIED = 'reloadedAt'
export function watchVersion() {
  // En sida gick inte att hämta: ladda om en gång av sig själv. Hjälper det inte visas raden i stället.
  window.addEventListener('vite:preloadError', (e) => {
    if (!navigator.onLine) return
    let last = 0
    try { last = Number(sessionStorage.getItem(TRIED)) || 0; sessionStorage.setItem(TRIED, String(Date.now())) } catch { /* */ }
    if (Date.now() - last < 60000) return tell()
    e.preventDefault()
    reloadNow()
  })
  const sw = navigator.serviceWorker
  if (!sw) return
  // Första gången appen installeras byts också ansvarig, men då är ingenting gammalt
  let had = !!sw.controller
  sw.addEventListener('controllerchange', () => { if (had) tell(); had = true })
  // Hemskärmsappen ligger ofta öppen i dagar: leta efter en ny version när den plockas fram
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sw.getRegistration().then((r) => r?.update()).catch(() => {})
  })
}
