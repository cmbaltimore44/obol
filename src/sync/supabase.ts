import { createClient } from '@supabase/supabase-js'
import type { PushResult, Remote } from './engine'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const configured = Boolean(url && key)

const AUTH_KEY = 'obol.auth'
export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})

/** The server says this session is no longer good. Local data is unaffected. */
export class SignInNeeded extends Error {}

/** Forget the session on this device, even with no connection. */
export async function forgetSession() {
  await Promise.race([
    supabase.auth.signOut({ scope: 'local' }).catch(() => undefined),
    new Promise((r) => setTimeout(r, 2500)),
  ])
  for (const k of Object.keys(localStorage)) if (k.startsWith(AUTH_KEY)) localStorage.removeItem(k)
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const call = () => supabase.rpc(fn, args).abortSignal(AbortSignal.timeout(20_000))
  let res = await call()
  if (res.error && res.status === 401) {
    // The phone's clock can disagree with the server about expiry. Refresh once, then ask.
    const { error } = await supabase.auth.refreshSession()
    if (error && error.name === 'AuthRetryableFetchError') throw error
    if (error) throw new SignInNeeded()
    res = await call()
    if (res.status === 401) throw new SignInNeeded()
  }
  if (res.error) throw new Error(res.error.message || 'Could not reach the server')
  return res.data as T
}

export const ensureDefaults = () => rpc<null>('ensure_defaults')
export const supabaseRemote: Remote = {
  push: (changes) => rpc<PushResult[]>('push_changes', { changes }),
  pull: (table, since, afterId, limit) =>
    rpc('pull_changes', { tbl: table, since, after_id: afterId, max_rows: limit }),
}
