import { test, expect, open, day } from './backend.js'

const PAGES = ['today', 'shopping', 'chores', 'calendar', 'meals', 'messages', 'finance', 'kids', 'vab', 'pickups', 'car', 'medicine', 'stats', 'reminders', 'review', 'childinfo', 'family', 'menu', 'more']

test.describe('alla sidor öppnas', () => {
  for (const colorScheme of ['light', 'dark']) {
    test(colorScheme === 'light' ? 'ljust' : 'mörkt', async ({ browser, page }) => {
      await page.emulateMedia({ colorScheme })
      for (const tab of PAGES) {
        await open(page, tab)
        await expect(page.locator('main'), tab).not.toContainText('Något gick fel')
        // Inget sticker ut i sidled på en vanlig telefon
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${tab} är för bred`).toBeLessThanOrEqual(390)
      }
    })
  }
})

test('Handla: skriv in flera varor, bocka av och ångra', async ({ page, db }) => {
  await open(page, 'shopping')
  const box = page.getByLabel('Lägg till i Veckohandling')
  await box.fill('2 gurkor, bröd')
  await box.press('Enter')
  await expect(page.getByLabel('Bocka av Bröd')).toBeVisible()
  await expect.poll(() => db.shopping_items.filter((i) => /gurk|bröd/i.test(i.name)).map((i) => i.qty || null)).toEqual(['2 st', null])
  await page.getByLabel('Bocka av Mjölk').click()
  await expect.poll(() => db.shopping_items.find((i) => i.name === 'Mjölk').done).toBe(true)
  await page.getByRole('button', { name: 'Ångra', exact: true }).click()
  await expect.poll(() => db.shopping_items.find((i) => i.name === 'Mjölk').done).toBe(false)
  await expect(page.getByLabel('Bocka av Mjölk')).toBeVisible()
})

test('Ta bort: går att ångra, och görs på riktigt när tiden är slut', async ({ page, db }) => {
  await open(page, 'reminders')
  const row = page.locator('li .tap', { hasText: 'Byt batteri i brandvarnaren' })
  const drop = async () => { await row.click(); await page.getByRole('button', { name: /Ta bort/ }).last().click(); await expect(row).toHaveCount(0) }
  await drop()
  expect(db.reminders).toHaveLength(1)
  await page.getByRole('button', { name: 'Ångra', exact: true }).click()
  await expect(row).toBeVisible()
  await drop()
  await page.clock.fastForward(7000)
  await expect.poll(() => db.reminders.length).toBe(0)
})

test('Kalender: en händelse över flera dagar', async ({ page, db }) => {
  await open(page, 'calendar')
  await page.locator('.fab').click()
  await page.getByLabel('Vad händer?').fill('Skidresa')
  await page.getByRole('button', { name: '+ Flera dagar' }).click()
  await page.getByLabel('Från').fill(day(2))
  await page.getByLabel('Till och med').fill(day(5))
  await page.getByRole('button', { name: 'Spara' }).click()
  await expect.poll(() => db.events.find((e) => e.title === 'Skidresa')?.ends_at).toBe('2026-12-25T23:00:00.000Z')
  expect(db.events.find((e) => e.title === 'Skidresa')).toMatchObject({ all_day: true, starts_at: '2026-12-21T23:00:00.000Z' })
})

test('Söndagsgenomgången från början till slut', async ({ page, db }) => {
  await open(page, 'today')
  await page.getByText('Planera veckan').click()
  await page.getByRole('button', { name: /Föreslå resten/ }).click()
  await expect.poll(() => new Set(db.meal_plan.map((m) => m.day)).size).toBe(8)
  await page.getByRole('button', { name: 'Nästa' }).click()
  // En fråga i taget tills alla har någon. Måndag jobbar Erik, då väljs Anna av sig själv.
  await expect(page.getByText('Vem lämnar och hämtar?')).toBeVisible()
  for (let i = 0; i < 12 && await page.locator('.rv-q').count(); i++) {
    const n = db.pickups?.length || 0
    await page.locator('.rv-who button').first().click()
    await expect.poll(() => db.pickups.length).toBe(n + 1)
    await page.waitForTimeout(50)
  }
  await page.getByRole('button', { name: 'Nästa' }).click()
  await page.getByRole('button', { name: 'Flytta en vecka' }).click()
  await expect.poll(() => db.chores.find((c) => c.title === 'Rensa förrådet').due_date).toBe(day(7))
  await page.getByRole('button', { name: /Hoppa över resten|Nästa/ }).click()
  await page.getByRole('button', { name: 'Nästa' }).click()
  await expect(page.getByText('7 av 7 middagar bestämda')).toBeVisible()
  await page.getByRole('button', { name: 'Till Idag' }).click()
  await expect(page.getByText('Planera veckan')).toHaveCount(0)
})

test('Fast vecka: rutnätet sparas och syns på dagarna', async ({ page, db }) => {
  await open(page, 'pickups')
  await page.getByRole('button', { name: /Fast vecka/ }).click()
  await page.getByLabel(/^Lämna Elsa Tis/).click()
  await expect.poll(() => db.households[0].pickup_pattern[db.ids.elsa]?.lamna).toEqual({ 2: db.ids.erik })
  await page.getByRole('button', { name: 'Klar' }).click()
  await expect(page.locator('.pk-btn', { hasText: '· fast' }).first()).toContainText('Erik')
})

test('Om barnet: lägg till en uppgift', async ({ page, db }) => {
  await open(page, 'childinfo')
  await expect(page.getByLabel('Ring Skolan')).toHaveAttribute('href', 'tel:081234567')
  await page.getByRole('button', { name: '+ Skostorlek' }).click()
  await page.getByLabel('Uppgift', { exact: true }).fill('34')
  await page.getByRole('button', { name: 'Spara' }).click()
  await expect.poll(() => db.child_info.find((x) => x.title === 'Skostorlek')?.value).toBe('34')
})

test('Sök öppnar kalendern på rätt dag', async ({ page }) => {
  await open(page, 'today')
  await page.getByLabel('Sök i hela appen').click()
  await page.getByRole('searchbox').fill('tandl')
  await page.locator('.search-hit', { hasText: 'Tandläkare' }).click()
  await expect(page.locator('main')).toContainText('Tandläkare')
})

test('Notiser: eget klockslag och avstängd sort sparas på en själv', async ({ page, db }) => {
  await page.addInitScript(() => { if (!('PushManager' in window)) window.PushManager = class {} })
  await open(page, 'family')
  await page.getByRole('button', { name: /Notiser/ }).click()
  const pick = page.getByLabel('Din morgonsammanfattning')
  test.skip(await pick.count() === 0, 'webbläsaren stöder inte notiser här')
  await pick.selectOption('')
  await expect.poll(() => db.members[0].push_prefs).toEqual({ morning: null })
})

test('Färre sidor: Mer har fem rader, Barnet och Hälsa har flikar (140)', async ({ page }) => {
  await open(page, 'more')
  await expect(page.locator('.more-list li')).toHaveCount(5)
  await page.locator('.more-list li', { hasText: 'Barnet' }).click()
  await expect(page.locator('.hub-tabs button')).toHaveText(['Stjärnor', 'Om barnet'])
  await page.locator('.tabs button', { hasText: 'Mer' }).click()
  await page.locator('.more-list li', { hasText: 'Hälsa' }).click()
  await expect(page.locator('.hub-tabs button')).toHaveText(['Medicin', 'VAB & sjukdagar'])
  await page.locator('.hub-tabs button', { hasText: 'VAB' }).click()
  await expect(page.locator('.hub-tabs button.active')).toHaveText('VAB & sjukdagar')
  // Tillbaka till Hälsa öppnar samma flik igen
  await page.locator('.tabs button', { hasText: 'Idag' }).click()
  await page.locator('.tabs button', { hasText: 'Mer' }).click()
  await page.locator('.more-list li', { hasText: 'Hälsa' }).click()
  await expect(page.locator('.hub-tabs button.active')).toHaveText('VAB & sjukdagar')
  // Gamla länkar (t.ex. från en notis) hamnar rätt
  await open(page, 'car')
  await expect(page.locator('.hub-tabs button.active')).toHaveText('Bilen')
  await expect(page.locator('.tabs button.active')).toHaveText(/Mer/)
})

test('Handla har två flikar och listorna hanteras från listväljaren (142)', async ({ page }) => {
  await open(page, 'shopping')
  await expect(page.locator('main .seg').first().locator('button')).toHaveText(['Lista', 'Hemma'])
  await page.locator('main .seg button', { hasText: 'Hemma' }).click()
  await expect(page.locator('main')).toContainText('Skafferi, kyl och frys')
  await expect(page.locator('.fab')).toHaveCount(1)
  await page.getByLabel('Inköpslista').selectOption('__manage')
  await expect(page.getByRole('button', { name: '+ Ny lista' })).toBeVisible()
})

test.describe('utloggad', () => {
  test.use({ signedIn: false })
  test('startsidan visas och går att logga in från', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: /Logga in/ }).first()).toBeVisible()
  })
})
