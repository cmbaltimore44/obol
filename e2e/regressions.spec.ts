import { expect, test, type Page } from '@playwright/test'
import { appendFile, cp, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { add, rows, signIn, start } from './helpers'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const digits = async (page: Page, text: string) => { for (const d of text) await button(page, d).click() }
/** Two taps before the first save can finish. */
const doubleTap = (page: Page, name: string) =>
  page.evaluate((n) => {
    const b = [...document.querySelectorAll('button')].reverse().find((e) => e.textContent === n)!
    b.click()
    b.click()
  }, name)
const fillStorage = (page: Page) =>
  page.evaluate(() => {
    const full = () => { throw new DOMException('full', 'QuotaExceededError') }
    IDBObjectStore.prototype.put = full
    IDBObjectStore.prototype.add = full
  })

test('a double tap saves once', async ({ page }) => {
  await start(page, 'double@test.dev')
  await button(page, 'Set cash count').click()
  await page.getByLabel('Cash you have right now').fill('50')
  await doubleTap(page, 'Save count')
  await expect(page.getByText('£50.00', { exact: true })).toBeVisible()

  await page.goto('/#/settings/trips')
  await button(page, 'Add trip').click()
  await page.getByLabel('Name').fill('Skye')
  await doubleTap(page, 'Save')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Skye/ })).toHaveCount(1)

  await page.goto('/#/add')
  await digits(page, '7')
  await button(page, 'Phone').click()
  await doubleTap(page, 'Save')
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
  await expect.poll(async () => (await rows('double@test.dev')).length).toBe(1)
})

test('tapping inside a pop-up keeps it open; tapping outside closes it', async ({ page }) => {
  await start(page, 'sheet@test.dev')
  await page.goto('/#/settings/trips')
  await button(page, 'Add trip').click()
  await page.getByLabel('Name').fill('Skye')
  const dialog = page.getByRole('dialog')
  await dialog.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)))
  const box = (await dialog.boundingBox())!
  await page.mouse.click(box.x + 8, box.y + box.height / 2)
  await expect(page.getByLabel('Name')).toHaveValue('Skye')
  await page.mouse.click(box.x + box.width / 2, box.y - 40)
  await expect(dialog).toHaveCount(0)
})

test('a form left open past midnight uses the new day, unless you picked one', async ({ page }) => {
  await page.clock.install({ time: new Date() })
  await start(page, 'midnight@test.dev')
  await page.goto('/#/add')
  const date = page.getByLabel('Date')
  const before = await date.inputValue()
  await page.clock.fastForward(24 * 3600_000)
  await expect(date).not.toHaveValue(before)
  await date.fill(before)
  await page.clock.fastForward(24 * 3600_000)
  await expect(date).toHaveValue(before)
})

test('an entry is not reported as failed when only the last-used card could not be stored', async ({ page }) => {
  await start(page, 'lastcard@test.dev')
  await page.evaluate(() => {
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith('obol.last')) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, k, v)
    }
  })
  await add(page, '5', 'Phone')
  await expect(page.getByText('Expense saved: £5.00')).toBeVisible()
})

test('Charts opens offline in the very first session', async ({ page, context }) => {
  await start(page, 'firstcharts@test.dev')
  await context.setOffline(true)
  await page.getByRole('link', { name: 'Charts' }).click()
  await expect(page.getByRole('img', { name: /Daily spending/ })).toBeVisible()
})

test('waits for one complete sync before opening', async ({ page }) => {
  await page.route('**/rpc/pull_changes', (r) => (r.request().postDataJSON().tbl === 'settings' ? r.continue() : r.abort()))
  await page.goto('/')
  await signIn(page, 'partial@test.dev')
  await expect(page.getByRole('button', { name: /^Offline/ })).toBeVisible()
  await expect(page.getByText('Getting your account ready')).toBeVisible()
  await page.unroute('**/rpc/pull_changes')
  await page.getByRole('button', { name: /^Offline/ }).click()
  await expect(page.getByRole('heading', { name: 'Set up Obol' })).toBeVisible()
})

test('semester dates explain a conflict, then save together', async ({ page }) => {
  await start(page, 'dates@test.dev')
  await page.goto('/#/settings')
  await page.getByLabel('Starts').fill('2027-09-01')
  await page.getByLabel('Starts').blur()
  await expect(page.getByRole('alert')).toContainText('the start is after the end')
  await expect(page.getByLabel('Starts')).toHaveValue('2027-09-01')
  await page.getByLabel('Ends').fill('2027-12-17')
  await page.getByLabel('Ends').blur()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.goto('/#/')
  await page.goto('/#/settings')
  await expect(page.getByLabel('Starts')).toHaveValue('2027-09-01')
  await expect(page.getByLabel('Ends')).toHaveValue('2027-12-17')
})

test('failed saves say so everywhere', async ({ page }) => {
  await start(page, 'full@test.dev')
  await add(page, '5', 'Phone')
  await expect(page.getByRole('button', { name: /^Synced/ })).toBeVisible()
  await page.goto('/#/settings')
  await fillStorage(page)
  const failed = page.getByText("Couldn't save on this device. Try again.")
  await page.getByLabel('Weekly everyday budget (USD)').fill('200')
  await page.getByLabel('Weekly everyday budget (USD)').blur()
  await expect(failed).toBeVisible()
  await expect(page.getByLabel('Weekly everyday budget (USD)')).toHaveValue('150.00')

  await page.goto('/#/settings/trips')
  await button(page, 'Add trip').click()
  await page.getByLabel('Name').fill('Skye')
  await button(page, 'Save').click()
  await expect(page.getByRole('dialog').getByText(/Couldn't save/)).toBeVisible()
  await button(page, 'Close').click()

  await page.goto('/#/activity')
  await page.getByText('Phone', { exact: true }).last().click()
  await button(page, 'Delete').click()
  await expect(failed).toBeVisible()
})

test('updating in one tab waits for a half-typed entry in another', async ({ context }, info) => {
  // A private copy of the app, so publishing an "update" can't disturb other tests.
  const dir = info.outputPath('site')
  await cp('test-results/.app', dir, { recursive: true })
  const types: Record<string, string> = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, 'http://x').pathname
    try {
      const body = await readFile(join(dir, path === '/' ? 'index.html' : path))
      res.writeHead(200, { 'content-type': types[extname(path === '/' ? '.html' : path)] ?? (path === '/' ? 'text/html' : 'application/octet-stream'), 'cache-control': 'no-cache' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  }).listen(0)
  try {
    const url = `http://localhost:${(server.address() as AddressInfo).port}/`
    const a = await context.newPage()
    await start(a, 'tabs@test.dev', url)
    await a.waitForFunction(() => navigator.serviceWorker.controller)
    const b = await context.newPage()
    await b.goto(`${url}#/add`)
    await digits(b, '12')
    for (const p of [a, b]) await p.evaluate(() => { (window as { sameLoad?: boolean }).sameLoad = true })
    const sameLoad = (p: Page) => p.evaluate(() => Boolean((window as { sameLoad?: boolean }).sameLoad))

    await appendFile(join(dir, 'sw.js'), '\n// new version')
    await a.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update() })
    await button(a, 'Update').click()
    await a.waitForFunction(() => !(window as { sameLoad?: boolean }).sameLoad)
    await b.waitForTimeout(1200)
    expect(await sameLoad(b)).toBe(true)
    await expect(b.getByText('£12')).toBeVisible()
    await button(b, 'Close').click()
    await b.waitForFunction(() => !(window as { sameLoad?: boolean }).sameLoad)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
