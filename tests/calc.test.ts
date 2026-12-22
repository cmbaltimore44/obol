import { describe, expect, it } from 'vitest'
import type { Category, Expense, PaymentMethod, Transfer, Trip } from '../src/db/types'
import { cashOnHand, everydayOnly, resolveUsd, semesterWeeks, sumUsd, totalsBy, tripTotals, weekTotal } from '../src/lib/calc'
import { expensesCsv, transfersCsv } from '../src/lib/csv'

const base = { created_at: '', updated_at: null, deleted_at: null }
const cat = (id: string, is_everyday: boolean): Category => ({ ...base, id, name: id, is_everyday, sort: 0, archived: false })
const cats = [cat('food', true), cat('lodging', false)]
const methods: PaymentMethod[] = [
  { ...base, id: 'cash', name: 'Cash', kind: 'cash', sort: 0, archived: false },
  { ...base, id: 'schwab', name: 'Schwab', kind: 'debit', sort: 0, archived: false },
]
let n = 0
const exp = (p: Partial<Expense>): Expense => ({
  ...base, id: `e${n++}`, spent_on: '2027-01-06', amount_minor: 1000, currency: 'GBP', rate_micros: 1_340_000,
  usd_cents: 1340, usd_overridden: false, category_id: 'food', payment_method_id: 'schwab', trip_id: null, note: '', ...p,
})
const rates = { gbp_rate_micros: 1_340_000, eur_rate_micros: 1_140_000 }

describe('spending rules', () => {
  it('leaves travel categories and anything on a trip out of everyday', () => {
    const list = [exp({}), exp({ category_id: 'lodging' }), exp({ trip_id: 't' })]
    expect(sumUsd(everydayOnly(list, cats))).toBe(1340)
    expect(sumUsd(list)).toBe(4020) // the total budget counts everything
  })
  it('keeps Sunday and Monday in different weeks', () => {
    const list = [exp({ spent_on: '2027-01-10' }), exp({ spent_on: '2027-01-11', usd_cents: 500 })]
    expect(weekTotal(list, '2027-01-07')).toBe(1340)
    expect(weekTotal(list, '2027-01-11')).toBe(500)
    expect(semesterWeeks(list, { semester_start: '2027-01-04', semester_end: '2027-01-17' }).map((w) => w.cents)).toEqual([1340, 500])
  })
  it('subtracts refunds', () => {
    expect(weekTotal([exp({}), exp({ amount_minor: -1000, usd_cents: -1340 })], '2027-01-06')).toBe(0)
  })
  it('totals by id and trip', () => {
    const trip: Trip = { ...base, id: 't', name: 'Paris', budget_cents: null, sort: 0, archived: false }
    const list = [exp({ trip_id: 't' }), exp({ category_id: 'lodging', usd_cents: 9000 })]
    expect(totalsBy(list, 'category_id')[0]).toEqual({ id: 'lodging', cents: 9000 })
    expect(tripTotals(list, [trip])[0].cents).toBe(1340)
  })
})

describe('cash on hand', () => {
  const move = (p: Partial<Transfer>): Transfer => ({
    ...base, id: `t${n++}`, moved_on: '2027-01-05', amount_minor: 10000, currency: 'GBP', rate_micros: 1_340_000,
    usd_cents: 13400, from_method_id: 'schwab', to_method_id: 'cash', note: '', ...p,
  })
  it('adds withdrawals, subtracts cash spending, and splits currencies', () => {
    const cash = cashOnHand(
      [exp({ payment_method_id: 'cash', amount_minor: 1550 }), exp({}), exp({ payment_method_id: 'cash', amount_minor: -500 })],
      [move({}), move({ currency: 'EUR', amount_minor: 2000 }), move({ from_method_id: null, amount_minor: -100 })],
      methods,
    )
    expect(cash).toEqual({ GBP: 10000 - 1550 + 500 - 100, EUR: 2000, USD: 0 })
  })
  it('exports transfers separately and by name', () => {
    expect(transfersCsv([move({})], { methods })).toContain('2027-01-05,100.00,GBP,1.34,134.00,Schwab,Cash,')
  })
})

describe('USD amount', () => {
  it('uses the current rate for new entries and the stored rate for edits', () => {
    expect(resolveUsd({ amount_minor: 1000, currency: 'EUR' }, rates)).toEqual({ rate_micros: 1_140_000, usd_cents: 1140, usd_overridden: false })
    const old = { currency: 'GBP' as const, rate_micros: 1_250_000 }
    expect(resolveUsd({ amount_minor: 2000, currency: 'GBP' }, rates, old).usd_cents).toBe(2500)
    expect(resolveUsd({ amount_minor: 2000, currency: 'EUR' }, rates, old).rate_micros).toBe(1_140_000)
  })
  it('prefers the statement figure, with the sign of the entry', () => {
    expect(resolveUsd({ amount_minor: -1000, currency: 'GBP', statementUsd: 1355 }, rates)).toMatchObject({ usd_cents: -1355, usd_overridden: true })
    expect(resolveUsd({ amount_minor: 1000, currency: 'USD', statementUsd: 1355 }, rates).usd_cents).toBe(1000)
  })
})

it('escapes CSV and defuses formulas', () => {
  const csv = expensesCsv([exp({ note: 'pint, "big"' }), exp({ note: '=1+1' }), exp({ amount_minor: -250, usd_cents: -335 })], {
    categories: cats, methods, trips: [],
  })
  expect(csv).toContain('"pint, ""big"""')
  expect(csv).toContain("'=1+1")
  expect(csv).toContain(',-2.50,GBP,')
})
