import Dexie, { type EntityTable } from 'dexie'
import type { Category, Expense, OutboxEntry, PaymentMethod, Settings, TableName, Tables, Transfer, Trip } from './types'

export class ObolDB extends Dexie {
  settings!: EntityTable<Settings, 'id'>
  categories!: EntityTable<Category, 'id'>
  payment_methods!: EntityTable<PaymentMethod, 'id'>
  trips!: EntityTable<Trip, 'id'>
  expenses!: EntityTable<Expense, 'id'>
  transfers!: EntityTable<Transfer, 'id'>
  outbox!: EntityTable<OutboxEntry, 'key'>
  meta!: EntityTable<{ key: string; value: string }, 'key'>

  /** One database per user, so signing in as someone else can never mix or erase data. */
  constructor(userId: string) {
    super(`obol-${userId}`)
    this.version(1).stores({
      settings: 'id',
      categories: 'id',
      payment_methods: 'id',
      trips: 'id',
      expenses: 'id, spent_on',
      transfers: 'id, moved_on',
      outbox: 'key, queuedAt',
      meta: 'key',
    })
  }
}

type NewRow<T extends TableName> = Omit<Tables[T], 'id' | 'created_at' | 'updated_at' | 'deleted_at'>

async function enqueue(db: ObolDB, table: TableName, rowId: string) {
  await db.outbox.put({
    key: `${table}:${rowId}`,
    table,
    rowId,
    mutationId: crypto.randomUUID(),
    queuedAt: Date.now(),
    error: null,
  })
}

/** Row and queue entry commit together or not at all. */
export async function createRow<T extends TableName>(db: ObolDB, table: T, data: NewRow<T>): Promise<string> {
  const id = crypto.randomUUID()
  const row = { ...data, id, created_at: new Date().toISOString(), updated_at: null, deleted_at: null }
  await db.transaction('rw', db.table(table), db.outbox, async () => {
    await db.table(table).add(row)
    await enqueue(db, table, id)
  })
  return id
}

export async function updateRow<T extends TableName>(
  db: ObolDB,
  table: T,
  id: string,
  patch: Partial<NewRow<T>> | { deleted_at: string | null },
): Promise<void> {
  await db.transaction('rw', db.table(table), db.outbox, async () => {
    const n = await db.table(table).where('id').equals(id).modify(patch)
    if (n !== 1) throw new Error(`No ${table} row ${id}`)
    await enqueue(db, table, id)
  })
}

export const deleteRow = (db: ObolDB, table: TableName, id: string) =>
  updateRow(db, table, id, { deleted_at: new Date().toISOString() })
export const restoreRow = (db: ObolDB, table: TableName, id: string) => updateRow(db, table, id, { deleted_at: null })
