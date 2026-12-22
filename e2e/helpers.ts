import { expect, type Page } from '@playwright/test'

const API = 'http://localhost:54399'
export const rows = async (email: string) => (await fetch(`${API}/rows?email=${email}`)).json() as Promise<{ note: string; amount_minor: number; deleted_at: string | null }[]>
export const revoke = (email: string) => fetch(`${API}/revoke`, { method: 'POST', body: JSON.stringify({ email }) })
export const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'page scrolls sideways').toBeLessThanOrEqual(0)

export async function signIn(page: Page, email: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Sign in' }).click()
}
export async function start(page: Page, email: string, url = '/') {
  await page.goto(url)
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
export async function add(page: Page, digits: string, category: string, note?: string) {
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
export const hero = (page: Page) => page.getByRole('region', { name: 'Everyday spending this week' })
