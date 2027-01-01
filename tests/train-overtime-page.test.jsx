// Övertid från tågdata: förslaget syns med försening, tid och knappar.
import { it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { readFileSync } from 'node:fs'
vi.mock('../src/supabase', () => ({ supabase: {} }))
const { default: TrainRegister, TrainSuggestions } = await import('../src/components/TrainOvertime.jsx')
const { shiftTours, trainSuggestions } = await import('../src/lib/trainOvertime.js')

const reg = JSON.parse(readFileSync(new URL('./fixtures/turregister-2026-12.json', import.meta.url), 'utf8'))
const shift = { key: 'a', title: 'M1L524', start: new Date(2026, 11, 16, 5, 26), end: new Date(2026, 11, 16, 14, 7) }
const late = { train: '527', dep_day: '2026-12-16', arr_day: '2026-12-16', adv_arr: '13:53', act_arr: new Date(2026, 11, 16, 14, 18).toISOString() }

it('visar förslaget och turen', () => {
  const tours = shiftTours([shift], { '2026-12': reg }, [late])
  const props = { me: { id: 'm' }, householdId: 'h', regRows: [{ month: '2026-12', ...reg }], reloadRegs: () => {}, tours, suggestions: trainSuggestions(tours), ot: {}, s: { salary: 43670 }, minMinutes: 15, reloadTrains: () => {} }
  const html = renderToString(createElement('div', null, createElement(TrainSuggestions, props), createElement(TrainRegister, props)))
  const text = html.replace(/<!-- -->/g, '')
  expect(text).toContain('Tåg 527 kom 26 min sent')
  expect(text).toContain('14:07–14:33 efter turslut')
  expect(text).toContain('+1 min i Malmö')
  expect(html).toContain('Lägg till')
  expect(text).toContain('Turregister: December 2026')
})
