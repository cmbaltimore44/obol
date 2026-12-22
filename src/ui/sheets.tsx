import { useState } from 'react'
import { useApp, useSettings } from '../app'
import { createRow, updateRow } from '../db/db'
import type { Category, PaymentMethod, Trip } from '../db/types'
import { cashOnHand, currentRate } from '../lib/calc'
import { CURRENCIES, formatMoney, parseAmount, SYMBOL, toDecimal, toUsdCents, type Currency } from '../lib/money'
import { Button, Field, Segmented, Sheet, useSave, useToast } from './kit'

export type ListKind = 'categories' | 'payment_methods' | 'trips'
export type ListRow = Category | PaymentMethod | Trip
const NOUN = { categories: 'category', payment_methods: 'card', trips: 'trip' } as const
const looksLikeCardNumber = (s: string) => /\d{12,}/.test(s.replace(/[ -]/g, ''))

/** Add, rename or archive one category, card or trip. */
export function ItemSheet({ kind, row, onClose, onCreated }: {
  kind: ListKind; row?: ListRow; onClose: () => void; onCreated?: (id: string) => void
}) {
  const { db, categories, methods, trips } = useApp()
  const list: ListRow[] = kind === 'categories' ? categories : kind === 'trips' ? trips : methods
  const isCash = row && 'kind' in row && row.kind === 'cash'
  const [name, setName] = useState(row?.name ?? '')
  const [type, setType] = useState<'credit' | 'debit'>(row && 'kind' in row && row.kind === 'debit' ? 'debit' : 'credit')
  const [everyday, setEveryday] = useState(row && 'is_everyday' in row ? row.is_everyday : true)
  const [budget, setBudget] = useState(row && 'budget_cents' in row && row.budget_cents !== null ? toDecimal(row.budget_cents) : '')
  const [error, setError] = useState<string | null>(null)
  const run = useSave()

  async function save() {
    const clean = name.trim()
    if (!clean) return setError('Enter a name')
    if (kind === 'payment_methods' && looksLikeCardNumber(clean)) return setError('Use a nickname, not a card number')
    if (list.some((x) => x.id !== row?.id && !x.archived && x.name.toLowerCase() === clean.toLowerCase()))
      return setError(`You already have a ${NOUN[kind]} with that name`)
    const budget_cents = budget.trim() ? parseAmount(budget) : null
    if (budget.trim() && budget_cents === null) return setError('Enter a budget like 400, or leave it blank')
    const fields =
      kind === 'categories' ? { name: clean, is_everyday: everyday }
      : kind === 'trips' ? { name: clean, budget_cents }
      : { name: clean, kind: isCash ? ('cash' as const) : type }
    await run(async () => {
      if (row) await updateRow(db, kind, row.id, fields)
      else {
        const sort = Math.max(0, ...list.filter((x) => !('kind' in x && x.kind === 'cash')).map((x) => x.sort)) + 1
        const id = await createRow(db, kind, { ...fields, sort, archived: false } as never)
        onCreated?.(id)
      }
      onClose()
    }, setError)
  }
  async function toggleArchive() {
    await run(async () => {
      await updateRow(db, kind, row!.id, { archived: !row!.archived })
      onClose()
    }, setError)
  }

  return (
    <Sheet title={`${row ? 'Edit' : 'Add'} ${isCash ? 'cash' : NOUN[kind]}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field
          label={kind === 'payment_methods' ? 'Nickname' : 'Name'} value={name} maxLength={60} autoComplete="off" error={error}
          placeholder={kind === 'payment_methods' ? 'e.g. Blue debit card' : undefined}
          hint={kind === 'payment_methods' && !isCash ? 'Never enter the card number.' : undefined}
          onChange={(e) => { setName(e.target.value); setError(null) }}
        />
        {kind === 'payment_methods' && !isCash && (
          <Segmented label="Card type" value={type} onChange={setType} options={[{ value: 'credit', label: 'Credit' }, { value: 'debit', label: 'Debit' }]} />
        )}
        {kind === 'trips' && (
          <Field label="Budget in USD (optional)" inputMode="decimal" value={budget} placeholder="400" onChange={(e) => setBudget(e.target.value)} />
        )}
        {kind === 'categories' && (
          <label className="flex min-h-14 items-center justify-between gap-4 rounded-2xl border border-line bg-card px-4 py-2">
            <span>
              <span className="block font-medium">Everyday spending</span>
              <span className="block text-sm text-muted">Counts toward your weekly budget. Changing it updates past weeks too.</span>
            </span>
            <input type="checkbox" className="size-6 shrink-0 accent-ink" checked={everyday} onChange={(e) => setEveryday(e.target.checked)} />
          </label>
        )}
        <Button type="submit" className="w-full">Save</Button>
        {row && !isCash && (
          <Button variant="soft" className="w-full" onClick={() => void toggleArchive()}>
            {row.archived ? 'Restore' : 'Archive'}
          </Button>
        )}
      </form>
    </Sheet>
  )
}

/** Count your wallet; the difference is saved as a correction, not as spending. */
export function CashCountSheet({ onClose }: { onClose: () => void }) {
  const { db, expenses, transfers, methods, today } = useApp()
  const settings = useSettings()
  const toast = useToast()
  const [currency, setCurrency] = useState<Currency>('GBP')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const run = useSave()
  const expected = cashOnHand(expenses, transfers, methods)[currency]

  async function save() {
    const counted = parseAmount(text)
    if (counted === null) return setError('Enter an amount like 45.20')
    const diff = counted - expected
    const cash = methods.find((m) => m.kind === 'cash')
    await run(async () => {
      if (diff && cash) {
        const rate_micros = currentRate(currency, settings)
        await createRow(db, 'transfers', {
          moved_on: today, amount_minor: diff, currency, rate_micros, usd_cents: toUsdCents(diff, rate_micros),
          from_method_id: null, to_method_id: cash.id, note: '',
        })
      }
      toast({ text: `Cash set to ${formatMoney(counted, currency)}` })
      onClose()
    }, setError)
  }
  return (
    <Sheet title="Set cash count" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Segmented label="Currency" value={currency} onChange={setCurrency} options={CURRENCIES.map((c) => ({ value: c, label: `${SYMBOL[c]} ${c}` }))} />
        <Field
          label="Cash you have right now" inputMode="decimal" value={text} error={error} placeholder="0.00"
          hint={`Obol expects ${formatMoney(expected, currency)}. The difference won't count as spending.`}
          onChange={(e) => { setText(e.target.value); setError(null) }}
        />
        <Button type="submit" className="w-full">Save count</Button>
      </form>
    </Sheet>
  )
}
