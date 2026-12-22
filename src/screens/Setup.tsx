import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useApp, useSettings } from '../app'
import { updateRow } from '../db/db'
import { Button, Card, MoneyField, useSave } from '../ui/kit'
import { ItemSheet } from '../ui/sheets'

/** Shown once, until setup_done syncs. Everything here can be changed later in Settings. */
export function Setup() {
  const { db, methods } = useApp()
  const s = useSettings()
  const run = useSave()
  const [adding, setAdding] = useState(false)
  const cards = methods.filter((m) => m.kind !== 'cash' && !m.archived)
  return (
    <main className="mx-auto max-w-md space-y-4 px-5 pt-[calc(2.5rem+env(safe-area-inset-top))] pb-10">
      <h1 className="text-[32px] leading-tight font-bold tracking-tight">Set up Obol</h1>
      <p className="text-muted">You can change all of this later in Settings.</p>
      <Card className="space-y-4">
        <h2 className="text-lg font-bold">Budgets</h2>
        <MoneyField label="Total budget (USD)" hint="Includes everything you enter: food, travel, trips, all cards." value={s.total_budget_cents} onSave={(n) => updateRow(db, 'settings', s.id, { total_budget_cents: n })} />
        <MoneyField label="Weekly everyday budget (USD)" hint="Leaves out flights, trains, lodging and trips." value={s.weekly_budget_cents} onSave={(n) => updateRow(db, 'settings', s.id, { weekly_budget_cents: n })} />
      </Card>
      <Card>
        <h2 className="text-lg font-bold">Your cards</h2>
        <p className="mb-3 text-sm text-muted">Nicknames only. Cash is already included.</p>
        <ul className="divide-y divide-line">
          {cards.map((c) => (
            <li key={c.id} className="flex min-h-12 items-center justify-between">
              <span className="font-medium">{c.name}</span>
              <span className="text-sm text-muted capitalize">{c.kind}</span>
            </li>
          ))}
        </ul>
        <Button variant="soft" className="mt-3 w-full" onClick={() => setAdding(true)}><Plus size={18} aria-hidden /> Add a card</Button>
      </Card>
      <Button className="w-full" onClick={() => void run(() => updateRow(db, 'settings', s.id, { setup_done: true }))}>
        {cards.length ? 'Start tracking' : 'Start with cash only'}
      </Button>
      {adding && <ItemSheet kind="payment_methods" onClose={() => setAdding(false)} />}
    </main>
  )
}
