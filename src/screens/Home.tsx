import { useState } from 'react'
import { useApp, useSettings } from '../app'
import { cashOnHand, everydayOnly, sumUsd, weekTotal } from '../lib/calc'
import { addDays, dayLabel, formatDate, weekStart } from '../lib/dates'
import { CURRENCIES, formatMoney } from '../lib/money'
import { ExpenseRow } from '../ui/entries'
import { BudgetDots, BudgetText, Card, Empty, Money } from '../ui/kit'
import { CashCountSheet } from '../ui/sheets'
import { SyncPill } from '../ui/SyncPill'

export function Home() {
  const { expenses, transfers, categories, methods, today } = useApp()
  const s = useSettings()
  const [counting, setCounting] = useState(false)
  const week = weekTotal(everydayOnly(expenses, categories), today)
  const total = sumUsd(expenses)
  const start = weekStart(today)
  const cash = cashOnHand(expenses, transfers, methods)
  const held = CURRENCIES.filter((c) => cash[c] !== 0)

  return (
    <>
      <header className="mb-4 flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight"><img src="/favicon.svg" alt="" className="size-8" />Obol</h1>
        <SyncPill />
      </header>
      <div className="space-y-3">
        <section aria-label="Everyday spending this week" className="rounded-[1.75rem] bg-coal p-6 text-white">
          <div className="flex justify-between text-sm text-white/70">
            <h2 className="font-medium">Everyday this week</h2>
            <span>{formatDate(start)} – {formatDate(addDays(start, 6))}</span>
          </div>
          <Money minor={week} className="mt-3 mb-6 block text-[56px] leading-none font-semibold" fracClass="text-white/50" />
          <BudgetDots spent={week} budget={s.weekly_budget_cents} dark />
          <div className="num mt-3 flex justify-between text-[15px]">
            <BudgetText spent={week} budget={s.weekly_budget_cents} dark />
            <span className="text-white/70">of {formatMoney(s.weekly_budget_cents)}</span>
          </div>
        </section>

        <Card>
          <h2 className="text-sm font-medium text-muted">Total budget</h2>
          <div className="mt-1 mb-4 flex items-baseline justify-between gap-2">
            <Money minor={total} className="text-3xl font-semibold" />
            <span className="num text-[15px] text-muted">of {formatMoney(s.total_budget_cents)}</span>
          </div>
          <BudgetDots spent={total} budget={s.total_budget_cents} />
          <p className="num mt-3 text-[15px]"><BudgetText spent={total} budget={s.total_budget_cents} /></p>
        </Card>

        <Card>
          <h2 className="text-sm font-medium text-muted">Cash on hand</h2>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-5">
            {(held.length ? held : (['GBP'] as const)).map((c) => <Money key={c} minor={cash[c]} currency={c} className="text-3xl font-semibold" />)}
          </div>
          {held.some((c) => cash[c] < 0) && <p className="mt-1 text-sm text-accent-ink">Below zero. You may have missed a withdrawal.</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <a href="#/add/atm" className="grid min-h-11 place-items-center rounded-full bg-canvas text-[15px] font-semibold">Add withdrawal</a>
            <button type="button" onClick={() => setCounting(true)} className="min-h-11 rounded-full bg-canvas text-[15px] font-semibold">Set cash count</button>
          </div>
        </Card>

        <div className="flex items-center justify-between px-1 pt-3">
          <h2 className="text-lg font-bold">Recent</h2>
          <a href="#/activity" className="inline-flex min-h-11 items-center px-1 text-[15px] font-medium text-muted">See all</a>
        </div>
        {expenses.length ? (
          <Card className="divide-y divide-line py-1.5">
            {expenses.slice(0, 5).map((e) => <ExpenseRow key={e.id} e={e} date={dayLabel(e.spent_on, today)} />)}
          </Card>
        ) : (
          <Empty>Nothing yet. Tap + to add your first expense.</Empty>
        )}
      </div>
      {counting && <CashCountSheet onClose={() => setCounting(false)} />}
    </>
  )
}
