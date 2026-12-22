import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { createRow, ObolDB } from '../src/db/db'
import type { PushChange } from '../src/sync/engine'

const fake = vi.hoisted(() => ({ pushed: [] as string[], onPull: undefined as undefined | (() => Promise<void>) }))
vi.mock('../src/sync/supabase', () => ({
  SignInNeeded: class extends Error {},
  ensureDefaults: async () => null,
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } }, error: null }) } },
  supabaseRemote: {
    push: async (changes: PushChange[]) => changes.map((c) => {
      const name = c.row.name as string
      if (name !== 'bad') fake.pushed.push(name)
      return { mutation_id: c.mutation_id, status: name === 'bad' ? 'rejected' : 'applied', row: { ...c.row, updated_at: '2027-01-01T00:00:00Z' } }
    }),
    pull: async () => {
      const hook = fake.onPull
      fake.onPull = undefined
      await hook?.()
      return []
    },
  },
}))
afterEach(() => vi.unstubAllGlobals())

it('sends a change made mid-sync even when another change is rejected', async () => {
  vi.stubGlobal('navigator', { onLine: true })
  const { SyncManager } = await import('../src/sync/manager')
  const db = new ObolDB('manager')
  const trip = (name: string) => createRow(db, 'trips', { name, budget_cents: null, sort: 0, archived: false })
  const manager = new SyncManager(db, 'me')
  await trip('bad')
  fake.onPull = async () => {
    await trip('good')
    void manager.sync()
  }
  await manager.sync()
  expect(fake.pushed).toEqual(['good'])
  expect(manager.getState().status).toBe('error')
  expect((await db.outbox.toArray()).map((o) => o.error !== null)).toEqual([true])
})
