// UI/UX-principerna (dec 2026): gummiband, popup, kryssruta, skelett och "Sparat" ska gå att rita upp.
import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { rubber, reducedMotion } from '../src/lib/motion.js'
import Sheet from '../src/components/Sheet.jsx'
import Fold from '../src/components/Fold.jsx'
import { Check } from '../src/components/Swipe.jsx'
import { Skeleton, SavedPulse } from '../src/components/Feedback.jsx'

describe('gummiband', () => {
  it('följer med mindre och mindre ju längre förbi kanten', () => {
    expect(rubber(0)).toBe(0)
    expect(rubber(50)).toBeLessThan(50)
    expect(rubber(400) - rubber(300)).toBeLessThan(rubber(100))
    expect(rubber(-50)).toBe(-rubber(50))
    expect(rubber(10000)).toBeLessThan(300)
  })
  it('reducedMotion fungerar även utan webbläsare', () => {
    expect(reducedMotion()).toBe(false)
  })
})

describe('komponenter', () => {
  it('popupen har ett grepp att dra i och en stängknapp', () => {
    const html = renderToString(createElement(Sheet, { title: 'Ny vara', onClose: () => {} }, 'innehåll'))
    expect(html).toContain('sheet-grab')
    expect(html).toContain('aria-label="Stäng"')
    expect(html).toContain('innehåll')
  })
  it('ruta på Idag ritas med sitt innehåll', () => {
    expect(renderToString(createElement(Fold, { id: 'shop', title: 'Handla' }, 'Mjölk'))).toContain('Mjölk')
  })
  it('ikryssad ruta visar bocken som tonar in', () => {
    expect(renderToString(createElement(Check, { checked: true, onChange: () => {}, label: 'x' }))).toContain('ico-in')
  })
  it('skelett och Sparat ritas utan fel', () => {
    expect(renderToString(createElement(Skeleton))).toContain('aria-label="Laddar"')
    expect(renderToString(createElement(SavedPulse))).toContain('aria-live')
  })
})
