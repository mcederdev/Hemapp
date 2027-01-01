// Köksskärmen: raden som visar hur dagen ligger till för den som kör tåg (WorkDay.jsx). Servern (min-tur) är påhittad här.
import { test, expect, NOW } from './backend.js'

const at = (min) => new Date(NOW.getTime() + min * 60000).toISOString()
const fake = (people) => async (route) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  const body = route.request().postDataJSON()
  expect(body.action).toBe('home')
  return route.fulfill({ status: 200, headers, json: { people } })
}

test('står still: plats, försening och när turen beräknas sluta', async ({ page, db }) => {
  await page.route('**/functions/v1/min-tur', fake([{
    member_id: db.ids.erik, state: 'stopped', startsAt: at(-300), endsAt: at(150), homeAt: at(164), lateMinutes: 14, canceled: [],
    train: { train: '536', from: 'Hässleholm C', to: 'Stockholm C', dep: at(-140), arr: at(55), eta: at(69), delayMinutes: 14, track: '18b' },
    place: 'Katrineholm C', progress: 0.55
  }]))
  await page.addInitScript(() => localStorage.setItem('tab', 'kitchen')); await page.goto('/')
  const card = page.locator('.k-work')
  await expect(card).toContainText('Erik')
  await expect(card).toContainText('Står still vid Katrineholm C')
  await expect(card).toContainText('+14')
  await expect(card).toContainText('Slutar ca 18:04')
  await expect(card).toContainText('14 min sent')
  await expect(card.getByRole('progressbar')).toBeVisible()
})

test('rast: kortare och längre rast förklaras', async ({ page, db }) => {
  await page.route('**/functions/v1/min-tur', fake([{
    member_id: db.ids.erik, state: 'break', startsAt: at(-300), endsAt: at(150), homeAt: at(150), lateMinutes: 0, canceled: [], place: 'Linköping C',
    next: { train: '543', from: 'Linköping C', to: 'Malmö C', dep: at(30), eta: at(200), delayMinutes: 9 },
    break: { kind: 'rast', plannedMinutes: 52, shorterBy: 6, longerBy: 9, until: at(31), plannedUntil: at(22), progress: 0.4 }
  }]))
  await page.addInitScript(() => localStorage.setItem('tab', 'kitchen')); await page.goto('/')
  const card = page.locator('.k-work')
  await expect(card).toContainText('Rast i Linköping C')
  await expect(card).toContainText('Till 15:51')
  await expect(card).toContainText('Rasten blev 6 min kortare')
  await expect(card).toContainText('Tåg 543 är 9 min sent, så rasten blir längre')
})

test('ingen som kör tåg i hushållet: ingen rad', async ({ page }) => {
  await page.route('**/functions/v1/min-tur', fake([]))
  await page.addInitScript(() => localStorage.setItem('tab', 'kitchen')); await page.goto('/')
  await expect(page.locator('.k-head')).toBeVisible()
  await expect(page.locator('.k-work')).toHaveCount(0)
})
