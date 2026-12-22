import { ArrowLeftRight } from 'lucide-react'
import { useApp } from '../app'
import type { Expense, Transfer } from '../db/types'
import { formatMoney } from '../lib/money'

const nameOf = (list: { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name ?? 'Unknown'

export function ExpenseRow({ e, date }: { e: Expense; date?: string }) {
  const { categories, methods, trips } = useApp()
  const category = nameOf(categories, e.category_id)
  const meta = [date, e.note && category, nameOf(methods, e.payment_method_id), e.trip_id && nameOf(trips, e.trip_id), e.amount_minor < 0 && 'Refund']
  return (
    <a href={`#/edit/expense/${e.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-canvas font-bold">{category[0]}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{e.note || category}</span>
        <span className="block truncate text-sm text-muted">{meta.filter(Boolean).join(' · ')}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className="num block font-semibold">{formatMoney(e.usd_cents)}</span>
        {e.currency !== 'USD' && <span className="num block text-sm text-muted">{formatMoney(e.amount_minor, e.currency)}</span>}
      </span>
    </a>
  )
}

export function TransferRow({ t }: { t: Transfer }) {
  const { methods } = useApp()
  const fix = !t.from_method_id
  return (
    <a href={`#/edit/transfer/${t.id}`} className="flex min-h-16 items-center gap-3 py-2.5">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full border border-line"><ArrowLeftRight size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{fix ? 'Cash count correction' : t.note || 'ATM withdrawal'}</span>
        <span className="block truncate text-sm text-muted">{fix ? 'Not spending' : `Transfer · ${nameOf(methods, t.from_method_id)} to cash`}</span>
      </span>
      <span className="num shrink-0 font-semibold text-muted">{formatMoney(t.amount_minor, t.currency)}</span>
    </a>
  )
}
