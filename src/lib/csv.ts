import type { Category, Expense, PaymentMethod, Transfer, Trip } from '../db/types'
import { rateToText, toDecimal } from './money'

function cell(v: string): string {
  // Stop spreadsheets from running a note as a formula. Real negative numbers are left alone.
  const safe = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
const toCsv = (rows: string[][]) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

export interface Lists {
  categories: Category[]
  methods: PaymentMethod[]
  trips: Trip[]
}
const nameOf = (list: { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name ?? ''

export function expensesCsv(expenses: Expense[], { categories, methods, trips }: Lists): string {
  const rows = [...expenses]
    .sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.created_at.localeCompare(b.created_at))
    .map((e) => [
      e.spent_on, toDecimal(e.amount_minor), e.currency, rateToText(e.rate_micros), toDecimal(e.usd_cents),
      e.usd_overridden ? 'yes' : 'no', nameOf(categories, e.category_id), nameOf(methods, e.payment_method_id),
      nameOf(trips, e.trip_id), e.note,
    ])
  return toCsv([['Date', 'Amount', 'Currency', 'Rate to USD', 'USD', 'USD from statement', 'Category', 'Paid with', 'Trip', 'Note'], ...rows])
}

export function transfersCsv(transfers: Transfer[], { methods }: Pick<Lists, 'methods'>): string {
  const rows = [...transfers]
    .sort((a, b) => a.moved_on.localeCompare(b.moved_on) || a.created_at.localeCompare(b.created_at))
    .map((t) => [
      t.moved_on, toDecimal(t.amount_minor), t.currency, rateToText(t.rate_micros), toDecimal(t.usd_cents),
      t.from_method_id ? nameOf(methods, t.from_method_id) : 'Cash count correction', nameOf(methods, t.to_method_id), t.note,
    ])
  return toCsv([['Date', 'Amount', 'Currency', 'Rate to USD', 'USD', 'From', 'To', 'Note'], ...rows])
}
