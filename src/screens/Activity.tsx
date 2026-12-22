import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useApp } from '../app'
import type { Expense, Transfer } from '../db/types'
import { sumUsd } from '../lib/calc'
import { dayLabel } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { ExpenseRow, TransferRow } from '../ui/entries'
import { Button, Card, cx, Empty, Money, PageTitle } from '../ui/kit'

const PAGE = 100
type Item = { date: string; at: string; e?: Expense; t?: Transfer }

export function Activity() {
  const { expenses, transfers, categories, methods, trips, today } = useApp()
  const [category, setCategory] = useState('')
  const [method, setMethod] = useState('')
  const [trip, setTrip] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const filtered = Boolean(category || method || trip)

  const matching = expenses.filter((e) =>
    (!category || e.category_id === category) && (!method || e.payment_method_id === method) &&
    (!trip || (trip === 'none' ? !e.trip_id : e.trip_id === trip)))
  const moves = category || trip ? [] : transfers.filter((t) => !method || t.from_method_id === method || t.to_method_id === method)
  const items: Item[] = [
    ...matching.map((e) => ({ date: e.spent_on, at: e.created_at, e })),
    ...moves.map((t) => ({ date: t.moved_on, at: t.created_at, t })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))

  const days = new Map<string, Item[]>()
  for (const i of items.slice(0, limit)) days.set(i.date, [...(days.get(i.date) ?? []), i])

  return (
    <>
      <PageTitle>Activity</PageTitle>
      <div className="no-bar -mx-5 mb-4 flex gap-2 overflow-x-auto px-5">
        <Filter label="Category" value={category} onChange={setCategory} options={categories} />
        <Filter label="Card" value={method} onChange={setMethod} options={methods} />
        <Filter label="Trip" value={trip} onChange={setTrip} options={[{ id: 'none', name: 'No trip' }, ...trips]} />
        {filtered && (
          <button type="button" className="min-h-11 shrink-0 px-3 text-[15px] font-semibold text-accent-ink" onClick={() => { setCategory(''); setMethod(''); setTrip('') }}>Clear</button>
        )}
      </div>
      {items.length > 0 && (
        <div className="mb-4 flex items-baseline justify-between px-1">
          <Money minor={sumUsd(matching)} className="text-3xl font-semibold" />
          <span className="text-sm text-muted">{matching.length} {matching.length === 1 ? 'expense' : 'expenses'}{filtered ? ' match' : ''}</span>
        </div>
      )}
      {!items.length && <Empty>{filtered ? 'Nothing matches these filters.' : 'Nothing yet. Tap + to add your first expense.'}</Empty>}
      <div className="space-y-5">
        {[...days].map(([date, list]) => (
          <section key={date}>
            <div className="mb-2 flex justify-between px-1 text-sm font-medium text-muted">
              <h2>{dayLabel(date, today)}</h2>
              <span className="num">{formatMoney(sumUsd(matching.filter((e) => e.spent_on === date)))}</span>
            </div>
            <Card className="divide-y divide-line py-1.5">
              {list.map((i) => (i.e ? <ExpenseRow key={i.e.id} e={i.e} /> : <TransferRow key={i.t!.id} t={i.t!} />))}
            </Card>
          </section>
        ))}
      </div>
      {items.length > limit && <Button variant="soft" className="mt-5 w-full" onClick={() => setLimit(limit + PAGE)}>Show more</Button>}
    </>
  )
}

function Filter({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: { id: string; name: string; archived?: boolean }[]
}) {
  return (
    <span className="relative shrink-0">
      <select aria-label={`Filter by ${label.toLowerCase()}`} value={value} onChange={(e) => onChange(e.target.value)}
        className={cx('min-h-11 max-w-44 appearance-none truncate rounded-full border py-0 pr-9 pl-4 font-medium', value ? 'border-ink bg-ink text-white' : 'border-line bg-card')}>
        <option value="">{label}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.archived ? ' (archived)' : ''}</option>)}
      </select>
      <ChevronDown size={16} aria-hidden className={cx('pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2', value && 'text-white')} />
    </span>
  )
}
