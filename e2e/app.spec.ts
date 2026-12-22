import { expect, test, type Page } from '@playwright/test'

const API = 'http://localhost:54399'
const rows = async (email: string) => (await fetch(`${API}/rows?email=${email}`)).json() as Promise<{ note: string; amount_minor: number; deleted_at: string | null }[]>
const revoke = (email: string) => fetch(`${API}/revoke`, { method: 'POST', body: JSON.stringify({ email }) })
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'page scrolls sideways').toBeLessThanOrEqual(0)

async function signIn(page: Page, email: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Sign in' }).click()
}
async function start(page: Page, email: string) {
  await page.goto('/')
  await signIn(page, email)
  await expect(page.getByRole('heading', { name: 'Set up Obol' })).toBeVisible()
  await expect(page.getByLabel('Total budget (USD)')).toHaveValue('5000.00')
  await page.getByRole('button', { name: 'Add a card' }).click()
  await page.getByLabel('Nickname').fill('Blue debit')
  await page.getByRole('button', { name: 'Debit', exact: true }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Start tracking' }).click()
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
}
async function add(page: Page, digits: string, category: string, note?: string) {
  await page.getByRole('link', { name: 'Add', exact: true }).click()
  await expect(page.getByText(/saved: /)).toHaveCount(0, { timeout: 1000 })
  for (const d of digits) await page.getByRole('button', { name: d === '.' ? 'Decimal point' : d, exact: true }).click()
  await page.getByRole('button', { name: category, exact: true }).click()
  if (note) {
    await page.getByLabel('Note').fill(note)
    await page.getByLabel('Note').blur()
  }
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Recent' })).toBeVisible()
}
const hero = (page: Page) => page.getByRole('region', { name: 'Everyday spending this week' })

test('works fully offline, survives a reload, and syncs once on reconnect', async ({ page, context }) => {
  const email = 'offline@test.dev'
  await start(page, email)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await add(page, '10', 'Eating out', 'online lunch')
  await expect(hero(page)).toContainText('$13.40')
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()

  await context.setOffline(true)
  await page.reload()
  await expect(hero(page)).toContainText('$13.40')
  await add(page, '4.50', 'Groceries & food', 'offline snack')
  await expect(page.getByRole('button', { name: /^Offline · 1 pending/ })).toBeVisible()
  await page.reload()
  await expect(page.getByText('offline snack')).toBeVisible()
  await page.getByRole('link', { name: 'Charts' }).click()
  await expect(page.getByRole('img', { name: /Daily spending/ })).toBeVisible()
  expect(await rows(email)).toHaveLength(1)

  await context.setOffline(false)
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
  expect((await rows(email)).map((r) => r.note)).toEqual(['online lunch', 'offline snack'])
})

test('an expired login never blocks the app or loses pending data', async ({ page, context }) => {
  const email = 'expired@test.dev'
  await start(page, email)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await add(page, '7', 'Going out', 'pint')
  // Make the saved session stale, then reopen offline.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('obol.auth')!)
    s.expires_at = 1
    localStorage.setItem('obol.auth', JSON.stringify(s))
  })
  await page.reload()
  await expect(page.getByText('pint')).toBeVisible()

  // Back online, but the server has revoked the session.
  await revoke(email)
  await context.setOffline(false)
  await page.reload()
  const pill = page.getByRole('button', { name: /^Sign in to sync · 1 pending/ })
  await expect(pill).toBeVisible()
  await expect(page.getByText('pint')).toBeVisible()
  expect(await rows(email)).toHaveLength(0)

  await pill.click()
  await page.getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
  expect(await rows(email)).toHaveLength(1)
})

test('refunds, withdrawals, editing, undo, filters and over-budget text', async ({ page }) => {
  await start(page, 'rules@test.dev')
  await page.getByRole('link', { name: 'Add withdrawal' }).click()
  for (const d of ['1', '0', '0']) await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('£100.00', { exact: true })).toBeVisible()
  await expect(hero(page)).toContainText('$0.00')

  await add(page, '200', 'Shopping', 'coat')
  await expect(hero(page)).toContainText('Over by $118.00')
  await page.getByRole('link', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Refund', exact: true }).click()
  for (const d of ['2', '0', '0']) await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Shopping', exact: true }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(hero(page)).toContainText('$150.00 left')

  // Travel counts toward the total budget, not the week.
  await add(page, '50', 'Lodging', 'hostel')
  await expect(hero(page)).toContainText('$150.00 left')
  await expect(page.getByText('$4,933.00 left')).toBeVisible()

  await page.getByRole('link', { name: 'Activity' }).click()
  await page.getByLabel('Filter by category').selectOption({ label: 'Lodging' })
  await expect(page.getByText('1 expense match')).toBeVisible()
  await expect(page.getByText('coat')).toHaveCount(0)
  await page.getByText('hostel').click()
  await page.getByLabel('USD on your statement').fill('70.10')
  await page.getByLabel('USD on your statement').blur()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('hostel').click()
  await expect(page.getByText('$70.10 from statement')).toBeVisible()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('hostel')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('hostel')).toBeVisible()
})

test('renaming and archiving a card keeps old entries intact', async ({ page }) => {
  await start(page, 'cards@test.dev')
  await add(page, '5', 'Phone')
  await page.goto('/#/settings/cards')
  await page.getByRole('button', { name: /Blue debit/ }).click()
  await page.getByLabel('Nickname').fill('4111 1111 1111 1111')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Use a nickname, not a card number')).toBeVisible()
  await page.getByLabel('Nickname').fill('Green debit')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: /Green debit/ }).click()
  await page.getByRole('button', { name: 'Archive' }).click()
  await expect(page.getByRole('heading', { name: 'Archived' })).toBeVisible()
  await page.goto('/#/activity')
  await expect(page.getByText('Green debit', { exact: true })).toBeVisible()
  await page.goto('/#/add')
  await expect(page.getByRole('button', { name: 'Green debit' })).toHaveCount(0)

  await page.goto('/#/settings')
  const download = page.waitForEvent('download')
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  await page.getByRole('button', { name: /Expenses/ }).click()
  expect((await download).suggestedFilename()).toMatch(/^obol-expenses-.*\.csv$/)

  // Budgets are set in the app; sign-out clears a fully synced device and data comes back.
  await page.getByLabel('Total budget (USD)').fill('6200')
  await page.getByLabel('Total budget (USD)').blur()
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await signIn(page, 'cards@test.dev')
  await expect(page.getByText('of $6,200.00')).toBeVisible()
  await expect(page.getByText('Phone', { exact: true })).toBeVisible()
})

async function addOn(page: Page, date: string, amount: string) {
  await page.goto('/#/add')
  for (const d of amount) await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Shopping', exact: true }).click()
  await page.getByLabel('Date').fill(date)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Recent' })).toBeVisible()
}

test('semester chart splits weeks on Monday and names over-budget weeks', async ({ page }, info) => {
  await start(page, 'semester@test.dev')
  await page.goto('/#/settings')
  await page.getByLabel('Starts').fill('2026-11-02')
  // Nov 8 is a Sunday, Nov 9 a Monday.
  for (const [date, amount] of [['2026-11-04', '140'], ['2026-11-08', '20'], ['2026-11-09', '60'], ['2026-11-18', '95']]) await addOn(page, date, amount)
  await page.goto('/#/charts')
  await page.getByRole('button', { name: 'Semester', exact: true }).click()
  await expect(page.getByText('1 week over budget')).toBeVisible()
  await page.screenshot({ path: info.outputPath('semester.png') })
  await page.getByText('Show as table').click()
  await expect(page.getByRole('row', { name: /Nov 2 \$214.40 Over by \$64.40/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Nov 9 \$80.40/ })).toBeVisible()
})

for (const [w, h] of [[390, 844], [320, 568]])
  test(`screens fit a ${w}px phone, with thumb-sized targets`, async ({ page }, info) => {
    await start(page, `look${w}@test.dev`)
    await page.goto('/#/settings/trips')
    await page.getByRole('button', { name: 'Add trip' }).click()
    await page.getByLabel('Name').fill('Isle of Skye')
    await page.getByLabel(/Budget in USD/).fill('300')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.goto('/#/')
    await add(page, '31.25', 'Groceries & food', 'Tesco')
    await add(page, '4.80', 'Eating out', 'Flat white and a scone')
    await add(page, '64', 'Lodging', 'Hostel in Skye')
    await page.getByText('Hostel in Skye').click()
    await page.getByRole('button', { name: 'Isle of Skye' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible()

    await page.setViewportSize({ width: w, height: h })
    for (const path of ['', 'activity', 'add', 'charts', 'settings', 'settings/categories']) {
      await page.goto(`/#/${path}`)
      if (path === 'charts') await expect(page.getByRole('heading', { name: 'Charts' })).toBeVisible()
      await page.waitForTimeout(200)
      await noOverflow(page)
      const small = await page.evaluate(() => [...document.querySelectorAll('button, a, select')]
        .map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width && (r.height < 43.5 || r.width < 40)).map(({ t, r }) => `${t} ${r.width}x${r.height}`))
      expect(small).toEqual([])
      await page.screenshot({ path: info.outputPath(`${w}-${path.replace('/', '-') || 'home'}.png`) })
      if (path === 'charts')
        for (const tab of ['Semester', 'Split', 'Trips']) {
          await page.getByRole('button', { name: tab, exact: true }).click()
          await page.waitForTimeout(150)
          await noOverflow(page)
          await page.screenshot({ path: info.outputPath(`${w}-charts-${tab}.png`) })
        }
    }
  })
