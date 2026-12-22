import { liveQuery } from 'dexie'
import type { ObolDB } from '../db/db'
import { syncOnce } from './engine'
import { ensureDefaults, SignInNeeded, supabase, supabaseRemote } from './supabase'

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'signin'
export interface SyncState {
  status: SyncStatus
  message: string | null
}

const timeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new TypeError('Timed out')), ms))])

export class SyncManager {
  private state: SyncState = { status: 'idle', message: null }
  private listeners = new Set<() => void>()
  private running: Promise<void> | null = null
  private again = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private cleanup: (() => void)[] = []

  constructor(private db: ObolDB, private userId: string) {}

  getState = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private set(status: SyncStatus, message: string | null = null) {
    this.state = { status, message }
    this.listeners.forEach((fn) => fn())
  }

  /** Sync on open, on reconnect, when the app comes to the front, and after each change. */
  start() {
    const now = () => void this.sync()
    const offline = () => this.set('offline')
    const visible = () => document.visibilityState === 'visible' && now()
    window.addEventListener('online', now)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visible)
    const sub = liveQuery(() => this.db.outbox.filter((e) => !e.error).count()).subscribe({
      next: (n) => { if (n > 0) this.schedule(700) },
      error: () => undefined,
    })
    this.cleanup = [
      () => window.removeEventListener('online', now),
      () => window.removeEventListener('offline', offline),
      () => document.removeEventListener('visibilitychange', visible),
      () => sub.unsubscribe(),
      () => clearTimeout(this.timer),
    ]
    now()
  }
  stop() {
    this.cleanup.forEach((fn) => fn())
    this.cleanup = []
  }

  private schedule(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.sync(), ms)
  }

  sync(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    clearTimeout(this.timer)
    this.running = this.loop().finally(() => { this.running = null })
    return this.running
  }

  private async loop() {
    let finished: boolean
    do {
      this.again = false
      finished = await this.run()
      // Go again for changes made meanwhile, even if some other change was rejected.
      // Runs that couldn't finish have their own retry timer.
    } while (this.again && finished)
  }

  /** True if the whole push and pull completed, whether or not every change was accepted. */
  private async run(): Promise<boolean> {
    if (!navigator.onLine) {
      this.set('offline')
      return false
    }
    this.set('syncing')
    try {
      const { data, error } = await timeout(supabase.auth.getSession(), 15_000)
      if (!data.session) {
        if (error?.name === 'AuthRetryableFetchError') throw error
        throw new SignInNeeded()
      }
      // Never send one person's queue under another person's login.
      if (data.session.user.id !== this.userId) throw new SignInNeeded()

      const work = async () => {
        if ((await this.db.settings.count()) === 0) await ensureDefaults()
        return syncOnce(this.db, supabaseRemote)
      }
      // One tab syncs at a time.
      const { rejected } = navigator.locks ? await navigator.locks.request('obol-sync', work) : await work()
      this.failures = 0
      this.set(rejected ? 'error' : 'idle', rejected ? `${rejected} change${rejected > 1 ? 's' : ''} not accepted` : null)
      return true
    } catch (e) {
      if (e instanceof SignInNeeded) {
        this.set('signin', 'Sign in again to sync. Nothing on this device is lost.')
        return false
      }
      const text = e instanceof Error ? e.message : String(e)
      const network = /fetch|network|timed? ?out|abort|load failed|connection/i.test(text)
      this.set(network ? 'offline' : 'error', network ? null : text)
      this.schedule(Math.min(15_000 * 2 ** this.failures++, 300_000))
      return false
    }
  }
}
