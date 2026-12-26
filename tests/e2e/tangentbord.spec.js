import { test, expect, open } from './backend.js'

// iPhone: tangentbordet krymper inte sidan, bara den synliga delen (visualViewport). Rutan ska då lägga sig
// ovanför tangentbordet i stället för bakom det (Ekonomi → + Ny räkning, 2026-12-26).
test('Rutan lägger sig ovanför tangentbordet', async ({ page }) => {
  await page.addInitScript(() => {
    const vv = new EventTarget()
    Object.assign(vv, { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { get: () => vv })
    window.__keyboard = (h) => { vv.height = innerHeight - h; vv.dispatchEvent(new Event('resize')) }
  })
  await open(page, 'finance')
  await page.locator('.fab').click()
  const sheet = page.getByRole('dialog', { name: 'Ny räkning' })
  await expect(sheet).toBeVisible()
  await page.evaluate(() => window.__keyboard(340))
  await expect.poll(async () => (await sheet.boundingBox()).y + (await sheet.boundingBox()).height).toBeLessThanOrEqual(844 - 340 + 1)
  await expect(page.getByRole('button', { name: 'Spara' })).toBeInViewport()
  // Tangentbordet ner igen: rutan tillbaka längst ner
  await page.evaluate(() => window.__keyboard(0))
  await expect.poll(async () => Math.round((await sheet.boundingBox()).y + (await sheet.boundingBox()).height)).toBe(844)
})

// Middag ikväll i full bredd (Handla tomt) med lång rätt och recept: alla fyra knappar ryms i kortet
test('Middagskortets knappar sticker inte ut', async ({ page, db }) => {
  const dish = 'Pad kra pao – thailändsk wok'
  db.meal_plan[0].dish = dish
  db.dish_items = [{ id: 'd1', household_id: db.households[0].id, dish, instructions: 'Woka', created_at: '2026-12-01T10:00:00Z' }]
  db.shopping_items = []
  for (const width of [440, 375]) {
    await page.setViewportSize({ width, height: 900 })
    await open(page, 'today')
    const hero = page.locator('.hero')
    await expect(hero.getByRole('button', { name: 'Recept' })).toBeVisible()
    const card = await hero.boundingBox()
    for (const b of await hero.getByRole('button').all()) {
      const r = await b.boundingBox()
      expect(r.x + r.width, `${width}px: ${await b.textContent()}`).toBeLessThanOrEqual(card.x + card.width)
    }
  }
})
