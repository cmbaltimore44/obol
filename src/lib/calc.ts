import type { Category, Expense, PaymentMethod, Settings, Transfer, Trip } from '../db/types'
import { CURRENCIES, toUsdCents, USD_RATE, type Currency } from './money'
import { addDays, weekDays, weekStart, weeksInRange, type IsoDate } from './dates'

export const sumUsd = (list: Expense[]) => list.reduce((s, e) => s + e.usd_cents, 0)
export const inRange = (list: Expense[], from: IsoDate, to: IsoDate) =>
  list.filter((e) => e.spent_on >= from && e.spent_on <= to)

/** Everyday = no trip, and the category is marked everyday. */
export function everydayOnly(expenses: Expense[], categories: Category[]): Expense[] {
  const travel = new Set(categories.filter((c) => !c.is_everyday).map((c) => c.id))
  return expenses.filter((e) => !e.trip_id && !travel.has(e.category_id))
}

export const weekTotal = (everyday: Expense[], day: IsoDate) => {
  const start = weekStart(day)
  return sumUsd(inRange(everyday, start, addDays(start, 6)))
}
export const dailyTotals = (everyday: Expense[], start: IsoDate) =>
  weekDays(start).map((date) => ({ date, cents: sumUsd(inRange(everyday, date, date)) }))
export const semesterWeeks = (everyday: Expense[], s: Pick<Settings, 'semester_start' | 'semester_end'>) =>
  weeksInRange(s.semester_start, s.semester_end).map((start) => ({ start, cents: weekTotal(everyday, start) }))

export function totalsBy(expenses: Expense[], key: 'category_id' | 'payment_method_id') {
  const m = new Map<string, number>()
  for (const e of expenses) m.set(e[key], (m.get(e[key]) ?? 0) + e.usd_cents)
  return [...m].map(([id, cents]) => ({ id, cents })).sort((a, b) => b.cents - a.cents)
}
export const tripTotals = (expenses: Expense[], trips: Trip[]) =>
  trips.map((trip) => ({ trip, cents: sumUsd(expenses.filter((e) => e.trip_id === trip.id)) }))

/** Withdrawals and corrections in, cash spending out. Kept separate per currency. */
export function cashOnHand(expenses: Expense[], transfers: Transfer[], methods: PaymentMethod[]): Record<Currency, number> {
  const cash = new Set(methods.filter((m) => m.kind === 'cash').map((m) => m.id))
  const out = Object.fromEntries(CURRENCIES.map((c) => [c, 0])) as Record<Currency, number>
  for (const t of transfers) {
    if (cash.has(t.to_method_id)) out[t.currency] += t.amount_minor
    if (t.from_method_id && cash.has(t.from_method_id)) out[t.currency] -= t.amount_minor
  }
  for (const e of expenses) if (cash.has(e.payment_method_id)) out[e.currency] -= e.amount_minor
  return out
}

export const currentRate = (currency: Currency, s: Pick<Settings, 'gbp_rate_micros' | 'eur_rate_micros'>) =>
  currency === 'GBP' ? s.gbp_rate_micros : currency === 'EUR' ? s.eur_rate_micros : USD_RATE

/** What to store for USD. Edits keep the entry's original rate unless its currency changes. */
export function resolveUsd(
  input: { amount_minor: number; currency: Currency; statementUsd?: number | null },
  settings: Pick<Settings, 'gbp_rate_micros' | 'eur_rate_micros'>,
  existing?: { currency: Currency; rate_micros: number },
) {
  const rate_micros =
    existing && existing.currency === input.currency ? existing.rate_micros : currentRate(input.currency, settings)
  const overridden = input.currency !== 'USD' && input.statementUsd != null
  return {
    rate_micros,
    usd_overridden: overridden,
    usd_cents: overridden
      ? Math.sign(input.amount_minor) * Math.abs(input.statementUsd!)
      : toUsdCents(input.amount_minor, rate_micros),
  }
}
