import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ObolDB } from './db/db'
import type { Category, Expense, OutboxEntry, PaymentMethod, Settings, Transfer, Trip } from './db/types'
import { today } from './lib/dates'
import { SyncManager, type SyncState } from './sync/manager'

export interface User { id: string; email: string }
const USER_KEY = 'obol.user'
/** Kept apart from the Supabase session, so an expired login never locks you out of your own data. */
export const loadUser = (): User | null => {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null')
  } catch {
    return null
  }
}
export const saveUser = (u: User | null) =>
  u ? localStorage.setItem(USER_KEY, JSON.stringify(u)) : localStorage.removeItem(USER_KEY)

export interface Data {
  /** undefined only before the very first sync. */
  settings: Settings | undefined
  categories: Category[]
  methods: PaymentMethod[]
  trips: Trip[]
  expenses: Expense[]
  transfers: Transfer[]
  outbox: OutboxEntry[]
  lastSync: string | null
}
interface AppContext extends Data {
  db: ObolDB
  user: User
  sync: SyncManager
  syncState: SyncState
  today: string
}
const Ctx = createContext<AppContext | null>(null)

export function useApp() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp outside AppProvider')
  return c
}
/** For screens that only render once settings exist. */
export function useSettings(): Settings {
  const { settings } = useApp()
  if (!settings) throw new Error('Settings not loaded')
  return settings
}

/** Rolls over at midnight and when the app is reopened. */
function useToday() {
  const [day, setDay] = useState(today)
  useEffect(() => {
    const check = () => setDay(today())
    const t = setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return day
}

const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at)
const bySort = (a: { sort: number; name: string }, b: { sort: number; name: string }) =>
  a.sort - b.sort || a.name.localeCompare(b.name)

export function AppProvider({ user, children, loading }: { user: User; children: ReactNode; loading: ReactNode }) {
  const db = useMemo(() => new ObolDB(user.id), [user.id])
  const sync = useMemo(() => new SyncManager(db, user.id), [db, user.id])
  const syncState = useSyncExternalStore(sync.subscribe, sync.getState)
  const day = useToday()

  useEffect(() => {
    sync.start()
    void navigator.storage?.persist?.()
    return () => sync.stop()
  }, [sync])

  const data = useLiveQuery(async (): Promise<Data> => {
    const [settings, categories, methods, trips, expenses, transfers, outbox, last] = await Promise.all([
      db.settings.toCollection().first(), db.categories.toArray(), db.payment_methods.toArray(), db.trips.toArray(),
      db.expenses.toArray(), db.transfers.toArray(), db.outbox.toArray(), db.meta.get('lastSync'),
    ])
    return {
      settings,
      categories: live(categories).sort(bySort),
      methods: live(methods).sort(bySort),
      trips: live(trips).sort(bySort),
      expenses: live(expenses).sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at)),
      transfers: live(transfers).sort((a, b) => b.moved_on.localeCompare(a.moved_on) || b.created_at.localeCompare(a.created_at)),
      outbox,
      lastSync: last?.value ?? null,
    }
  }, [db])

  if (!data) return loading
  return <Ctx.Provider value={{ ...data, db, user, sync, syncState, today: day }}>{children}</Ctx.Provider>
}
