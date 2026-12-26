import { useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { reducedMotion, SPRING } from '../lib/motion'

// En inställning som en kort rad. Trycker man på raden växer samma ruta ut på plats och visar innehållet.
// Innehållet är ofta en befintlig ruta (.card med rubrik); den ramen och rubriken göms i CSS (.expand-body).
export default function Expand({ title, icon, summary, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen)
  const ref = useRef(null)
  const fromH = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current, h0 = fromH.current
    fromH.current = null
    if (h0 == null || !el?.animate || reducedMotion()) return
    const h1 = el.offsetHeight
    if (h0 === h1) return
    el.style.overflow = 'hidden'
    el.animate([{ height: `${h0}px` }, { height: `${h1}px` }], { duration: 220, easing: SPRING }).finished
      .finally(() => { el.style.overflow = '' }).catch(() => {})
    const body = el.querySelector('.expand-body')
    if (open && body) body.animate([{ clipPath: 'inset(0 0 100% 0)', opacity: 0.3 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], { duration: 220, easing: 'ease-out' })
  }, [open])
  const toggle = () => { fromH.current = ref.current?.offsetHeight ?? null; setOpen(!open) }
  return (
    <div ref={ref} className={`card compact expand ${open ? 'open' : ''}`}>
      <button className="card-head expand-head" onClick={toggle} aria-expanded={open}>
        <span className="row grow">{icon && <Icon name={icon} size={18} />}<strong>{title}</strong></span>
        {!open && summary && <span className="muted small expand-sum">{summary}</span>}
        <Icon name="chevron" size={18} className={`muted expand-caret ${open ? 'open' : ''}`} />
      </button>
      {open && <div className="expand-body">{children}</div>}
    </div>
  )
}
