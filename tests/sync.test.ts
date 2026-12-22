import 'fake-indexeddb/auto'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createRow, deleteRow, ObolDB, updateRow } from '../src/db/db'
import { syncOnce } from '../src/sync/engine'
import { addUser, asUser, PgRemote, startPg } from './pg'

let pg: PGlite
let uid: string
let phone: ObolDB
let laptop: ObolDB
let phoneNet: PgRemote
let laptopNet: PgRemote
let n = 0

beforeAll(async () => { pg = await startPg() })
afterAll(() => pg.close())
beforeEach(async () => {
  uid = await addUser(pg)
  phone = new ObolDB(`phone-${++n}`)
  laptop = new ObolDB(`laptop-${n}`)
  phoneNet = new PgRemote(pg, uid)
  laptopNet = new PgRemote(pg, uid)
  await syncOnce(phone, phoneNet)
  await syncOnce(laptop, laptopNet)
})

async function spend(db: ObolDB, note = 'lunch', amount = 1000) {
  const category = (await db.categories.toArray()).find((c) => c.name === 'Eating out')!
  const cash = (await db.payment_methods.toArray())[0]
  return createRow(db, 'expenses', {
    spent_on: '2027-01-06', amount_minor: amount, currency: 'GBP', rate_micros: 1_340_000, usd_cents: amount * 1.34,
    usd_overridden: false, category_id: category.id, payment_method_id: cash.id, trip_id: null, note,
  })
}
const serverExpenses = () =>
  asUser<{ id: string; note: string; deleted_at: unknown }>(pg, uid, 'select * from public.expenses')

describe('first sign-in', () => {
  it('seeds categories and Cash once, and no cards', async () => {
    await asUser(pg, uid, 'select public.ensure_defaults()')
    await syncOnce(phone, phoneNet)
    expect(await phone.categories.count()).toBe(11)
    expect((await phone.payment_methods.toArray()).map((m) => m.name)).toEqual(['Cash'])
    expect(await phone.settings.toArray()).toMatchObject([
      { total_budget_cents: 500000, weekly_budget_cents: 15000, semester_start: '2027-01-04', semester_end: '2027-05-30' },
    ])
  })
})

describe('offline work', () => {
  it('keeps edits locally, then syncs them to another device', async () => {
    phoneNet.offline = true
    const id = await spend(phone)
    await updateRow(phone, 'expenses', id, { note: 'long lunch' })
    const other = await spend(phone, 'oops')
    await deleteRow(phone, 'expenses', other)
    await expect(syncOnce(phone, phoneNet)).rejects.toThrow()
    expect(await phone.outbox.count()).toBe(2)
    expect((await phone.expenses.get(id))!.note).toBe('long lunch')

    phoneNet.offline = false
    await syncOnce(phone, phoneNet)
    expect(await phone.outbox.count()).toBe(0)
    await syncOnce(laptop, laptopNet)
    expect((await laptop.expenses.get(id))!.note).toBe('long lunch')
    expect((await laptop.expenses.get(other))!.deleted_at).not.toBeNull()
  })
  it('sends a new card and trip before the expense that uses them', async () => {
    const id = await spend(phone)
    const card = await createRow(phone, 'payment_methods', { name: 'Travel card', kind: 'credit', sort: 1, archived: false })
    const trip = await createRow(phone, 'trips', { name: 'Paris', budget_cents: 50000, sort: 0, archived: false })
    await updateRow(phone, 'expenses', id, { payment_method_id: card, trip_id: trip })
    expect((await syncOnce(phone, phoneNet)).rejected).toBe(0)
  })
  it('survives closing and reopening the app', async () => {
    const id = await spend(phone)
    phone.close()
    const reopened = new ObolDB(`phone-${n}`)
    expect(await reopened.outbox.count()).toBe(1)
    await syncOnce(reopened, phoneNet)
    expect((await serverExpenses()).map((e) => e.id)).toEqual([id])
  })
})

describe('retries', () => {
  it('never duplicates when the reply is lost', async () => {
    const id = await spend(phone)
    phoneNet.loseReplies = 2
    await expect(syncOnce(phone, phoneNet)).rejects.toThrow('Connection lost')
    await expect(syncOnce(phone, phoneNet)).rejects.toThrow('Connection lost')
    expect(await phone.outbox.count()).toBe(1)
    await syncOnce(phone, phoneNet)
    expect((await serverExpenses()).map((e) => e.id)).toEqual([id])
    expect(await phone.expenses.count()).toBe(1)
    expect(await phone.outbox.count()).toBe(0)
  })
  it('does not undo a newer edit made elsewhere after a lost reply', async () => {
    const id = await spend(phone, 'from phone')
    phoneNet.loseReplies = 1
    await expect(syncOnce(phone, phoneNet)).rejects.toThrow()
    await syncOnce(laptop, laptopNet)
    await updateRow(laptop, 'expenses', id, { note: 'fixed on laptop' })
    await syncOnce(laptop, laptopNet)
    await syncOnce(phone, phoneNet)
    expect((await serverExpenses())[0].note).toBe('fixed on laptop')
    expect((await phone.expenses.get(id))!.note).toBe('fixed on laptop')
  })
  it('keeps an edit made while a sync is in flight', async () => {
    const id = await spend(phone, 'first')
    phoneNet.onPush = async () => {
      phoneNet.onPush = undefined
      await updateRow(phone, 'expenses', id, { note: 'second' })
    }
    await syncOnce(phone, phoneNet)
    await syncOnce(phone, phoneNet)
    expect((await phone.expenses.get(id))!.note).toBe('second')
    expect((await serverExpenses())[0].note).toBe('second')
  })
})

describe('conflicts', () => {
  it('lets the last change to reach the server win on every device', async () => {
    const id = await spend(phone)
    await syncOnce(phone, phoneNet)
    await syncOnce(laptop, laptopNet)
    await updateRow(phone, 'expenses', id, { note: 'phone' })
    await updateRow(laptop, 'expenses', id, { note: 'laptop' })
    await syncOnce(phone, phoneNet)
    await syncOnce(laptop, laptopNet)
    await syncOnce(phone, phoneNet)
    for (const db of [phone, laptop]) expect((await db.expenses.get(id))!.note).toBe('laptop')
  })
  it('does not let a wrong phone clock affect the order', async () => {
    const id = await spend(phone)
    await syncOnce(phone, phoneNet)
    await phone.expenses.update(id, { updated_at: '2099-01-01T00:00:00Z' })
    await updateRow(phone, 'expenses', id, { note: 'clock ahead' })
    await syncOnce(phone, phoneNet)
    expect(new Date((await phone.expenses.get(id))!.updated_at!).getFullYear()).toBeLessThan(2099)
  })
})

describe('rejected changes', () => {
  it('stay queued with a reason, without blocking others, and go through once fixed', async () => {
    const bad = await spend(phone, 'bad')
    await updateRow(phone, 'expenses', bad, { category_id: crypto.randomUUID() })
    const good = await spend(phone, 'good')
    expect((await syncOnce(phone, phoneNet)).rejected).toBe(1)
    expect((await serverExpenses()).map((e) => e.id)).toEqual([good])
    expect((await phone.outbox.toArray())[0].error).toBeTruthy()
    expect((await phone.expenses.get(bad))!.note).toBe('bad')

    const category = (await phone.categories.toArray())[0]
    await updateRow(phone, 'expenses', bad, { category_id: category.id })
    expect((await syncOnce(phone, phoneNet)).rejected).toBe(0)
    expect(await phone.outbox.count()).toBe(0)
  })
  it('refuses anything that looks like a card number', async () => {
    await createRow(phone, 'payment_methods', { name: '4111 1111 1111 1111', kind: 'credit', sort: 1, archived: false })
    expect((await syncOnce(phone, phoneNet)).rejected).toBe(1)
  })
})

describe('scale and privacy', () => {
  it('pages through more rows than one request holds', async () => {
    for (let i = 0; i < 620; i++) await spend(phone, `n${i}`)
    await syncOnce(phone, phoneNet)
    await syncOnce(laptop, laptopNet)
    expect(await laptop.expenses.count()).toBe(620)
  })
  it('hides and protects rows from other users', async () => {
    const id = await spend(phone)
    await syncOnce(phone, phoneNet)
    const stranger = await addUser(pg)
    expect(await asUser(pg, stranger, 'select * from public.expenses')).toEqual([])
    await asUser(pg, stranger, `update public.expenses set note = 'hacked'`)
    const row = await phone.expenses.get(id)
    const [res] = await new PgRemote(pg, stranger).push([
      { mutation_id: crypto.randomUUID(), table: 'expenses', row: { ...row, note: 'hacked' } },
    ])
    expect(res.status).toBe('rejected')
    expect((await serverExpenses())[0].note).toBe('lunch')
    await expect(asUser(pg, uid, 'delete from public.expenses')).rejects.toThrow(/permission denied/)
    await expect(new PgRemote(pg, '').push([])).rejects.toThrow('Not signed in')
  })
})
