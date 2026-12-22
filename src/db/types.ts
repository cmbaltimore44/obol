import type { Currency } from '../lib/money'
import type { IsoDate } from '../lib/dates'

export interface Base {
  id: string
  created_at: string
  /** Set by the server. Null until the row has synced once. */
  updated_at: string | null
  deleted_at: string | null
}
export interface Category extends Base {
  name: string
  is_everyday: boolean
  sort: number
  archived: boolean
}
export type MethodKind = 'credit' | 'debit' | 'cash'
export interface PaymentMethod extends Base {
  name: string
  kind: MethodKind
  sort: number
  archived: boolean
}
export interface Trip extends Base {
  name: string
  budget_cents: number | null
  sort: number
  archived: boolean
}
export interface Expense extends Base {
  spent_on: IsoDate
  amount_minor: number
  currency: Currency
  rate_micros: number
  usd_cents: number
  usd_overridden: boolean
  category_id: string
  payment_method_id: string
  trip_id: string | null
  note: string
}
/** Money moved, not spent. from = null means a cash count correction. */
export interface Transfer extends Base {
  moved_on: IsoDate
  amount_minor: number
  currency: Currency
  rate_micros: number
  usd_cents: number
  from_method_id: string | null
  to_method_id: string
  note: string
}
export interface Settings extends Base {
  weekly_budget_cents: number
  total_budget_cents: number
  gbp_rate_micros: number
  eur_rate_micros: number
  semester_start: IsoDate
  semester_end: IsoDate
  setup_done: boolean
}
export interface Tables {
  settings: Settings
  categories: Category
  payment_methods: PaymentMethod
  trips: Trip
  expenses: Expense
  transfers: Transfer
}
export type TableName = keyof Tables
/** Parents first, so references always exist on the server. */
export const TABLES: TableName[] = ['settings', 'categories', 'payment_methods', 'trips', 'expenses', 'transfers']

export interface OutboxEntry {
  /** `${table}:${rowId}`: one pending entry per row, always meaning "the row as it is now". */
  key: string
  table: TableName
  rowId: string
  /** Changes on every edit. The server records it, so a retry is recognized. */
  mutationId: string
  queuedAt: number
  error: string | null
}
