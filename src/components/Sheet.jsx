import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reducedMotion, rubber, tapOrigin, confirmSaved, SPRING, EASE_OUT } from '../lib/motion'

// Popup som växer fram ur raden/knappen man tryckte på (annars glider den upp nerifrån).
// Stängs med ✕, tryck utanför, Escape eller genom att dra ner i greppet överst.
// Sparas ett formulär i rutan och föräldern sedan stänger den visas "✓ Sparat".
export default function Sheet({ title, onClose, children, tall = false }) {
  // Stäng bara om både tryck och släpp sker utanför rutan (inte när man markerar text och drar ut musen)
  const downOutside = useRef(false)
  const sheetRef = useRef(null)
  const bgRef = useRef(null)
  const submitted = useRef(false)
  const closing = useRef(false)
  const drag = useRef(null)
  const [dy, setDy] = useState(0)

  // Animerar ut och stänger sedan. Används när man själv stänger (✕, utanför, dra, Escape).
  const close = () => {
    if (closing.current) return
    closing.current = true
    submitted.current = false
    const el = sheetRef.current, bg = bgRef.current
    if (!el || reducedMotion() || !el.animate) return onClose()
    const from = getComputedStyle(el).transform
    el.animate([{ transform: from === 'none' ? 'translateY(0)' : from }, { transform: 'translateY(100%)' }], { duration: 170, easing: EASE_OUT, fill: 'forwards' })
    bg?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'forwards' }).finished.then(onClose, onClose)
  }
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && closeRef.current()
    document.addEventListener('keydown', onKey)
    document.body.classList.add('no-scroll')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('no-scroll')
      // Föräldern stängde rutan efter att formuläret skickats = det sparades
      if (submitted.current) confirmSaved()
    }
  }, [])

  // Öppna: väx fram ur det man tryckte på (samma element som expanderar), annars glid upp
  useLayoutEffect(() => {
    const el = sheetRef.current, bg = bgRef.current
    if (!el?.animate || reducedMotion()) return
    bg?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' })
    const o = tapOrigin()
    const r = el.getBoundingClientRect()
    const s = o?.getBoundingClientRect()
    // Bara rader och breda knappar växer fram på plats. Från en liten knapp (som plusknappen) blev rutan
    // halvt avklippt från vänster medan tangentbordet åkte upp, så då glider den upp i stället.
    if (s && s.height > 0 && s.height < r.height && s.top < r.bottom && s.width >= r.width * 0.5) {
      const L = Math.max(0, s.left - r.left), R = Math.max(0, r.right - s.right), B = Math.max(0, r.height - s.height)
      el.animate([
        { transform: `translateY(${s.top - r.top}px)`, clipPath: `inset(0px ${R}px ${B}px ${L}px round 12px)` },
        { transform: 'translateY(0)', clipPath: 'inset(0px 0px 0px 0px round 18px)' }
      ], { duration: 280, easing: SPRING })
    } else {
      el.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 260, easing: SPRING })
    }
  }, [])

  // Tangentbordet på iPhone lägger sig ovanpå sidan utan att krympa den, så en ruta längst ner hamnar bakom det.
  // Bakgrunden följer därför den synliga delen av skärmen (visualViewport): rutan lägger sig direkt ovanför
  // tangentbordet, och fältet man skriver i rullas fram inne i rutan.
  useEffect(() => {
    const vv = window.visualViewport, bg = bgRef.current
    if (!vv || !bg) return
    let raf = 0
    const fit = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const kb = window.innerHeight - vv.height - vv.offsetTop
        if (kb < 80 && vv.offsetTop < 1) { bg.classList.remove('kb'); bg.style.top = bg.style.height = ''; return }
        bg.classList.add('kb')
        bg.style.top = `${Math.round(vv.offsetTop)}px`
        bg.style.height = `${Math.round(vv.height)}px`
        const f = document.activeElement
        if (f && sheetRef.current?.contains(f) && f.scrollIntoView) setTimeout(() => f.scrollIntoView({ block: 'nearest' }), 30)
      })
    }
    fit()
    vv.addEventListener('resize', fit)
    vv.addEventListener('scroll', fit)
    return () => { cancelAnimationFrame(raf); vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit) }
  }, [])

  // Dra ner i greppet för att stänga. Uppåt gummibandar den lite och fjädrar tillbaka.
  const down = (e) => { drag.current = { y: e.touches[0].clientY, t: Date.now() } }
  const move = (e) => {
    if (!drag.current) return
    const d = e.touches[0].clientY - drag.current.y
    setDy(d > 0 ? d : rubber(d, 120))
  }
  const up = () => {
    if (!drag.current) return
    const v = dy / Math.max(1, Date.now() - drag.current.t)
    drag.current = null
    if (dy > 110 || (dy > 30 && v > 0.6)) close()
    else setDy(0)
  }

  return (
    <div ref={bgRef} className="sheet-bg" onPointerDown={(e) => { downOutside.current = e.target === e.currentTarget }}
      onClick={(e) => { if (e.target === e.currentTarget && downOutside.current) close(); downOutside.current = false }}>
      <div ref={sheetRef} className={`sheet ${tall ? 'tall' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}
        onSubmit={() => { submitted.current = true }}
        style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}>
        <div className="sheet-grab-zone" onTouchStart={down} onTouchMove={move} onTouchEnd={up} onTouchCancel={up}>
          <div className="sheet-grab" aria-hidden="true" />
          <div className="row between sheet-head">
            <h3 className="cap">{title}</h3>
            <button type="button" className="close-btn" onClick={close} aria-label="Stäng">✕</button>
          </div>
        </div>
        {children}
      </div>
    </div>
  )
}

// Rund plusknapp nere till höger
export function Fab({ onClick, label = 'Lägg till' }) {
  return <button className="fab" onClick={onClick} aria-label={label}>+</button>
}

// Plusknapp som först frågar hur man vill lägga till: skanna streckkoden eller skriva själv.
// options = [{ icon, label, onClick }]
export function FabMenu({ options, label = 'Lägg till' }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  const pick = (o) => { setOpen(false); o.onClick() }
  return (
    <>
      {open && <div className="fab-bg" onClick={() => setOpen(false)} />}
      {open && (
        <div className="fab-menu" role="menu" aria-label={label}>
          {options.map((o, i) => (
            <button key={o.label} role="menuitem" style={{ '--i': options.length - 1 - i }} onClick={() => pick(o)}><span aria-hidden="true">{o.icon}</span> {o.label}</button>
          ))}
        </div>
      )}
      <button className={`fab ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-label={open ? 'Stäng' : label} aria-expanded={open}>+</button>
    </>
  )
}
