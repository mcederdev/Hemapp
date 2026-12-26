import { readFileSync } from 'node:fs'
import { test, expect, open } from './backend.js'

// Övertid, förslag A (2026-12-26): en summa överst, Att göra-lista och resten i utfällbara rader
const reg = JSON.parse(readFileSync(new URL('../fixtures/turregister-2026-12.json', import.meta.url), 'utf8'))
test('Övertidssidan: Att göra överst, resten fälls ut', async ({ page, db }) => {
  const E = db.ids.erik, H = db.households[0].id
  const R = (o) => ({ id: crypto.randomUUID(), household_id: H, member_id: E, created_at: '2026-12-01T10:00:00Z', ...o })
  db.overtime_settings = [{ member_id: E, household_id: H, salary: 43670, min_minutes: 0, tours: {}, paid: {} }]
  db.events.push(
    R({ title: 'M1L524', category: 'jobb', starts_at: '2026-12-16T05:26:00+01:00', ends_at: '2026-12-16T14:07:00+01:00' }),
    R({ title: 'M1L494', category: 'jobb', starts_at: '2026-12-09T19:23:00+01:00', ends_at: '2026-12-10T11:05:00+01:00' }),
    R({ title: 'M1L536', category: 'jobb', starts_at: '2026-11-28T11:26:00+01:00', ends_at: '2026-11-28T20:07:00+01:00' }))
  db.overtime = [
    R({ day: '2026-12-12', starts_at: '2026-12-12T21:54:00+01:00', ends_at: '2026-12-12T22:31:00+01:00', note: 'Tåg 1081 sent', free_day: false, kvarts_min: 0, reported_at: null }),
    R({ day: '2026-12-05', starts_at: '2026-12-05T14:10:00+01:00', ends_at: '2026-12-05T14:52:00+01:00', free_day: true, kvarts_min: 0, reported_at: null }),
    R({ day: '2026-11-28', starts_at: '2026-11-28T20:07:00+01:00', ends_at: '2026-11-28T21:12:00+01:00', free_day: false, kvarts_min: 0, reported_at: '2026-11-30T10:00:00Z' })]
  db.tour_registers = [R({ month: '2026-12', ...reg, dismissed: [], uploaded_at: '2026-12-01T10:00:00Z' })]
  db.train_times = [R({ train: '527', dep_day: '2026-12-16', arr_day: '2026-12-16', adv_arr: '13:53', act_arr: '2026-12-16T14:18:00+01:00', fetched_at: '2026-12-16T15:00:00Z' })]
  await page.addInitScript(() => localStorage.setItem('financeView', 'overtime'))
  await page.setViewportSize({ width: 440, height: 956 }) // Magnus telefon
  if (process.env.SHOTS_DARK) await page.emulateMedia({ colorScheme: 'dark' })
  await open(page, 'finance')
  const sec = page.locator('section.ot-page')
  await expect(sec.getByText('hittills + planerat')).toBeVisible()
  await expect(sec.getByText('Tåg 527 kom 25 min sent')).toBeVisible()
  await expect(sec.getByText('1 överliggning saknar tider')).toBeVisible()
  await expect(sec.getByText('Rapportera 2 pass')).toBeVisible()
  // Inget av det som sällan behövs syns förrän raden fälls ut
  await expect(sec.getByText('Vardag 06–20')).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/overtid-ljust.png`, fullPage: true })
  await sec.getByRole('button', { name: /Per månad/ }).click()
  await expect(sec.getByText('OB totalt')).toBeVisible()
  await sec.getByRole('button', { name: /Lön, satser/ }).click()
  await expect(sec.getByText('Vardag 06–20')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/overtid-utfallt.png`, fullPage: true })
  // Inget sticker ut åt sidan (då zoomar telefonen ut och plusknappen hamnar utanför skärmen)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(440)
  // Plusknappen öppnar rutan för att lägga till övertid (den gömmer sig när man scrollar nedåt)
  await page.mouse.wheel(0, -3000)
  await page.getByRole('button', { name: 'Lägg till övertid' }).click()
  await expect(page.getByRole('dialog', { name: 'Övertid' })).toBeVisible()
})
