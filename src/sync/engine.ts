import type { ObolDB } from '../db/db'
import { TABLES, type OutboxEntry, type TableName } from '../db/types'

export interface PushChange {
  mutation_id: string
  table: TableName
  row: Record<string, unknown>
}
export interface PushResult {
  mutation_id: string
  status: 'applied' | 'duplicate' | 'rejected'
  /** The server's current copy of the row, when it was accepted. */
  row?: Record<string, unknown>
  error?: string
}
export interface Remote {
  push(changes: PushChange[]): Promise<PushResult[]>
  pull(table: TableName, since: string, afterId: string, limit: number): Promise<Record<string, unknown>[]>
}

const PUSH_BATCH = 50
const PULL_PAGE = 500
const EPOCH = '1970-01-01T00:00:00Z'
const NIL = '00000000-0000-0000-0000-000000000000'
/** Re-read a little history: a row stamped before our cursor may have committed after we read. */
const OVERLAP_MS = 2 * 60_000

/** user_id belongs to the server; it never lives in the local copy. */
function toLocal(row: Record<string, unknown>) {
  const { user_id: _drop, ...rest } = row
  return rest
}

export async function pushPending(db: ObolDB, remote: Remote): Promise<number> {
  let rejected = 0
  const attempted = new Set<string>()
  for (;;) {
    // Take each mutation at most once per run, so a rejected row can't loop or block the rest.
    const queue = (await db.outbox.toArray())
      .filter((e) => !attempted.has(e.mutationId))
      .sort((a, b) => TABLES.indexOf(a.table) - TABLES.indexOf(b.table) || a.queuedAt - b.queuedAt)
      .slice(0, PUSH_BATCH)
    if (!queue.length) return rejected

    const sent: OutboxEntry[] = []
    const changes: PushChange[] = []
    await db.transaction('r', [db.outbox, ...TABLES.map((t) => db.table(t))], async () => {
      for (const { key } of queue) {
        // Re-read inside the transaction so the mutation id always matches the row we send.
        const entry = await db.outbox.get(key)
        const row = entry && (await db.table(entry.table).get(entry.rowId))
        if (!entry || !row) continue
        const { updated_at: _serverOwned, ...payload } = row
        sent.push(entry)
        changes.push({ mutation_id: entry.mutationId, table: entry.table, row: payload })
      }
    })
    for (const e of queue) attempted.add(e.mutationId)
    for (const e of sent) attempted.add(e.mutationId)
    if (!changes.length) continue

    // If this throws (offline, timeout, lost response) the queue is untouched and we retry later.
    const results = new Map((await remote.push(changes)).map((r) => [r.mutation_id, r]))

    for (const entry of sent) {
      const result = results.get(entry.mutationId)
      await db.transaction('rw', db.table(entry.table), db.outbox, async () => {
        const current = await db.outbox.get(entry.key)
        // Edited again while the request was in flight: keep the newer change queued.
        if (!current || current.mutationId !== entry.mutationId) return
        if (result && result.status !== 'rejected') {
          await db.outbox.delete(entry.key)
          if (result.row) await db.table(entry.table).put(toLocal(result.row))
        } else {
          rejected++
          await db.outbox.update(entry.key, { error: result?.error ?? 'The server did not confirm this change' })
        }
      })
    }
  }
}

export async function pullTable(db: ObolDB, remote: Remote, table: TableName): Promise<void> {
  const cursorKey = `cursor:${table}`
  const saved = (await db.meta.get(cursorKey))?.value
  let since = saved ? new Date(Date.parse(saved) - OVERLAP_MS).toISOString() : EPOCH
  let afterId = NIL
  for (;;) {
    const rows = await remote.pull(table, since, afterId, PULL_PAGE)
    if (rows.length) {
      const last = rows[rows.length - 1]
      since = last.updated_at as string
      afterId = last.id as string
      await db.transaction('rw', db.table(table), db.outbox, db.meta, async () => {
        for (const row of rows) {
          // Never overwrite an edit that hasn't reached the server yet.
          if (await db.outbox.get(`${table}:${row.id}`)) continue
          await db.table(table).put(toLocal(row))
        }
        await db.meta.put({ key: cursorKey, value: since })
      })
    }
    if (rows.length < PULL_PAGE) return
  }
}

export async function syncOnce(db: ObolDB, remote: Remote): Promise<{ rejected: number }> {
  const rejected = await pushPending(db, remote)
  for (const table of TABLES) await pullTable(db, remote, table)
  await db.meta.put({ key: 'lastSync', value: new Date().toISOString() })
  return { rejected }
}
