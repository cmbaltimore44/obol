import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import type { PushChange, PushResult, Remote } from '../src/sync/engine'

/** Real Postgres running the real migration, with a stand-in for Supabase's auth schema. */
export async function startPg() {
  const pg = await PGlite.create()
  await pg.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to authenticated, anon;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  `)
  await pg.exec(readFileSync(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8'))
  return pg
}

/** Run one statement the way Supabase would: as `authenticated`, in its own transaction. */
export async function asUser<T>(pg: PGlite, uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('app.uid', $1, true)`, [uid ?? ''])
    await tx.exec('set local role authenticated')
    return (await tx.query<T>(sql, params)).rows
  })
}

export async function addUser(pg: PGlite, uid = crypto.randomUUID() as string) {
  await pg.query('insert into auth.users values ($1)', [uid])
  await asUser(pg, uid, 'select public.ensure_defaults()')
  return uid
}

export class PgRemote implements Remote {
  offline = false
  /** Apply the push on the server, then drop the reply. */
  loseReplies = 0
  onPush?: (changes: PushChange[]) => Promise<void>
  private pg: PGlite
  private uid: string
  constructor(pg: PGlite, uid: string) {
    this.pg = pg
    this.uid = uid
  }

  async push(changes: PushChange[]) {
    if (this.offline) throw new TypeError('Failed to fetch')
    const [{ r }] = await asUser<{ r: PushResult[] }>(this.pg, this.uid, 'select public.push_changes($1::jsonb) r', [
      JSON.stringify(changes),
    ])
    await this.onPush?.(changes)
    if (this.loseReplies > 0) {
      this.loseReplies--
      throw new TypeError('Connection lost')
    }
    return r
  }
  async pull(table: string, since: string, afterId: string, limit: number) {
    if (this.offline) throw new TypeError('Failed to fetch')
    const [{ r }] = await asUser<{ r: Record<string, unknown>[] }>(
      this.pg, this.uid, 'select public.pull_changes($1, $2, $3, $4) r', [table, since, afterId, limit],
    )
    return r
  }
}
