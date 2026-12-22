import { Delete, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApp, useSettings } from '../app'
import { createRow, deleteRow, restoreRow, updateRow } from '../db/db'
import type { Expense, Transfer } from '../db/types'
import { resolveUsd } from '../lib/calc'
import { dayLabel, isValidDate } from '../lib/dates'
import { CURRENCIES, formatMoney, parseAmount, rateToText, SYMBOL, toDecimal, type Currency } from '../lib/money'
import { go, replace } from '../lib/router'
import { Button, Chip, cx, Field, SAVE_FAILED, Segmented, useToast } from '../ui/kit'
import { ItemSheet, type ListKind } from '../ui/sheets'

type Mode = 'expense' | 'refund' | 'atm'
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']
const LAST = { expense: 'obol.lastMethod', atm: 'obol.lastAtm' }

function press(text: string, key: string): string {
  if (key === 'back') return text.slice(0, -1)
  if (key === '.') return text.includes('.') ? text : `${text || '0'}.`
  const next = text === '0' ? key : text + key
  return parseAmount(next) === null ? text : next
}

export function EntryForm({ mode: initialMode, expense, transfer }: { mode: Mode; expense?: Expense; transfer?: Transfer }) {
  const { db, categories, methods, trips, today } = useApp()
  const settings = useSettings()
  const toast = useToast()
  const old = expense ?? transfer

  const [mode, setMode] = useState<Mode>(initialMode)
  const [text, setText] = useState(old ? toDecimal(Math.abs(old.amount_minor)).replace(/\.00$/, '') : '')
  const [currency, setCurrency] = useState<Currency>(old?.currency ?? 'GBP')
  const [category, setCategory] = useState(expense?.category_id ?? '')
  const cards = methods.filter((m) => m.kind !== 'cash')
  const pick = (atm: boolean) => {
    const options = (atm ? cards : methods).filter((m) => !m.archived)
    const last = localStorage.getItem(atm ? LAST.atm : LAST.expense)
    return (options.find((m) => m.id === last) ?? options[0])?.id ?? ''
  }
  const [method, setMethod] = useState(expense?.payment_method_id ?? transfer?.from_method_id ?? pick(initialMode === 'atm'))
  const [trip, setTrip] = useState(expense?.trip_id ?? '')
  // Follows the calendar until you pick a date, so a form left open past midnight isn't a day behind.
  const [picked, setDate] = useState(expense?.spent_on ?? transfer?.moved_on ?? null)
  const date = picked ?? today
  const [note, setNote] = useState(old?.note ?? '')
  const wasOverridden = expense?.usd_overridden
  const [statement, setStatement] = useState(wasOverridden ? toDecimal(Math.abs(expense!.usd_cents)) : '')
  const [typing, setTyping] = useState(false)
  const [adding, setAdding] = useState<ListKind | null>(null)
  const [saving, setSaving] = useState(false)
  /** Set at once, unlike state, so a second tap can't slip in. Stays set after success, while the screen closes. */
  const busy = useRef(false)

  const atm = mode === 'atm'
  const amount = parseAmount(text) ?? 0
  const signed = mode === 'refund' ? -amount : amount
  const statementUsd = !atm && statement.trim() ? parseAmount(statement) : null
  const badStatement = !atm && currency !== 'USD' && statement.trim() !== '' && statementUsd === null
  const usd = resolveUsd({ amount_minor: signed, currency, statementUsd }, settings, old)

  const missing = !amount ? 'Enter an amount'
    : !atm && !category ? 'Pick a category'
    : !method ? 'Add a card first'
    : !isValidDate(date) ? 'Pick a date'
    : badStatement ? 'Check the USD figure' : null

  // The last "saved" message would sit on top of the keypad.
  useEffect(() => toast(null), [toast])

  // Typing on a real keyboard works too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return
      const key = e.key === 'Backspace' ? 'back' : e.key
      if (KEYS.includes(key)) {
        e.preventDefault()
        setText((t) => press(t, key))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const leave = () => replace(old ? '/activity' : '/')

  function switchMode(next: Mode) {
    if ((next === 'atm') !== atm) setMethod(pick(next === 'atm'))
    setMode(next)
  }

  async function save() {
    if (missing || busy.current) return
    busy.current = true
    setSaving(true)
    try {
      const money = { amount_minor: signed, currency, note: note.trim() }
      if (atm) {
        const cash = methods.find((m) => m.kind === 'cash')!
        const fields = { ...money, rate_micros: usd.rate_micros, usd_cents: usd.usd_cents, moved_on: date, from_method_id: method, to_method_id: transfer?.to_method_id ?? cash.id }
        if (transfer) await updateRow(db, 'transfers', transfer.id, fields)
        else await createRow(db, 'transfers', fields)
      } else {
        const fields = { ...money, ...usd, spent_on: date, category_id: category, payment_method_id: method, trip_id: trip || null }
        if (expense) await updateRow(db, 'expenses', expense.id, fields)
        else await createRow(db, 'expenses', fields)
      }
      if (!old) {
        try {
          localStorage.setItem(atm ? LAST.atm : LAST.expense, method)
        } catch {
          // Only a convenience. The entry itself is already saved.
        }
      }
      toast({ text: `${atm ? 'Withdrawal' : mode === 'refund' ? 'Refund' : 'Expense'} saved: ${formatMoney(amount, currency)}` })
      leave()
    } catch {
      busy.current = false
      setSaving(false)
      toast({ text: SAVE_FAILED })
    }
  }
  async function remove() {
    if (busy.current) return
    busy.current = true
    const table = expense ? 'expenses' : 'transfers'
    const failed = () => toast({ text: SAVE_FAILED })
    try {
      await deleteRow(db, table, old!.id)
      toast({ text: 'Deleted', action: { label: 'Undo', run: () => void restoreRow(db, table, old!.id).catch(failed) } })
      leave()
    } catch {
      busy.current = false
      failed()
    }
  }

  if (transfer && !transfer.from_method_id)
    return (
      <main className="mx-auto max-w-md px-5 pt-[calc(1rem+env(safe-area-inset-top))]">
        <TopBar title="Cash count correction" onClose={leave} />
        <p className="num mt-8 text-5xl font-semibold">{formatMoney(transfer.amount_minor, transfer.currency)}</p>
        <p className="mt-3 mb-8 text-muted">Saved {dayLabel(transfer.moved_on, today)} so cash on hand matched your wallet. It isn't spending.</p>
        <Button variant="danger" className="w-full" onClick={() => void remove()}><Trash2 size={18} aria-hidden /> Delete correction</Button>
      </main>
    )

  const show = <T extends { id: string; archived: boolean }>(list: T[], current: string) => list.filter((x) => !x.archived || x.id === current)
  const fieldFocus = { onFocus: () => setTyping(true), onBlur: () => setTyping(false) }

  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col pt-[calc(0.5rem+env(safe-area-inset-top))]">
      <div className="px-5">
        <TopBar title={old ? 'Edit' : 'Add'} onClose={leave} onDelete={old ? () => void remove() : undefined} />
        {!transfer && (
          <Segmented
            label="Type" value={mode} onChange={switchMode}
            options={[{ value: 'expense', label: 'Expense' }, { value: 'refund', label: 'Refund' }, ...(expense ? [] : [{ value: 'atm' as const, label: 'ATM' }])]}
          />
        )}
        <div className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0" aria-live="polite">
            <p className={cx('num truncate text-[44px] leading-none font-semibold', !text && 'text-faint')}>
              {mode === 'refund' && '−'}{SYMBOL[currency]}{text || '0'}
            </p>
            <p className="num mt-1 h-5 text-sm text-muted">
              {currency !== 'USD' && amount > 0 && `${formatMoney(usd.usd_cents)} ${usd.usd_overridden ? 'from statement' : `at ${rateToText(usd.rate_micros)}`}`}
            </p>
          </div>
          <div role="group" aria-label="Currency" className="flex shrink-0 rounded-full bg-line/70 p-1">
            {CURRENCIES.map((c) => (
              <button key={c} type="button" aria-label={c} aria-pressed={c === currency} onClick={() => setCurrency(c)}
                className={cx('size-11 rounded-full text-lg font-semibold', c === currency ? 'bg-ink text-white' : 'text-muted')}>
                {SYMBOL[c]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
        {!atm && (
          <Group label="Category">
            <div className="flex flex-wrap gap-1.5">
              {show(categories, category).map((c) => <Chip key={c.id} on={c.id === category} onClick={() => setCategory(c.id)} className="px-3">{c.name}</Chip>)}
            </div>
          </Group>
        )}
        <Group label={atm ? 'Withdrawn from' : 'Paid with'}>
          <div className="no-bar -mx-5 flex gap-2 overflow-x-auto px-5">
            {show(atm ? cards : methods, method).map((m) => <Chip key={m.id} on={m.id === method} onClick={() => setMethod(m.id)}>{m.name}</Chip>)}
            <Chip onClick={() => setAdding('payment_methods')}><Plus size={16} aria-hidden /> Card</Chip>
          </div>
        </Group>
        {!atm && (
          <Group label="Trip">
            <div className="no-bar -mx-5 flex gap-2 overflow-x-auto px-5">
              <Chip on={!trip} onClick={() => setTrip('')}>None</Chip>
              {show(trips, trip).map((t) => <Chip key={t.id} on={t.id === trip} onClick={() => setTrip(t.id)}>{t.name}</Chip>)}
              <Chip onClick={() => setAdding('trips')}><Plus size={16} aria-hidden /> Trip</Chip>
            </div>
          </Group>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          <Field label="Note" value={note} maxLength={500} placeholder="Optional" onChange={(e) => setNote(e.target.value)} {...fieldFocus} />
        </div>
        {!atm && currency !== 'USD' && (
          <Field
            label="USD on your statement" inputMode="decimal" placeholder="Optional, replaces the estimate" value={statement}
            error={badStatement ? 'Enter an amount like 13.55' : null} onChange={(e) => setStatement(e.target.value)} {...fieldFocus}
          />
        )}
      </div>

      <div className="border-t border-line bg-canvas px-5 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {!typing && (
          <div className="mb-2 grid grid-cols-3 gap-1.5">
            {KEYS.map((k) => (
              <button key={k} type="button" aria-label={k === 'back' ? 'Delete digit' : k === '.' ? 'Decimal point' : k} onClick={() => setText((t) => press(t, k))}
                className="num grid h-[clamp(2.75rem,5.6dvh,3rem)] place-items-center rounded-2xl bg-card text-2xl font-medium select-none active:bg-line">
                {k === 'back' ? <Delete size={22} aria-hidden /> : k}
              </button>
            ))}
          </div>
        )}
        <button type="button" disabled={Boolean(missing) || saving} onClick={() => void save()}
          className="min-h-13 w-full rounded-full bg-ink text-lg font-semibold text-white transition active:scale-[0.98] disabled:bg-line disabled:text-muted">
          {missing ?? 'Save'}
        </button>
      </div>
      {adding && (
        <ItemSheet kind={adding} onClose={() => setAdding(null)} onCreated={(id) => (adding === 'trips' ? setTrip(id) : setMethod(id))} />
      )}
    </main>
  )
}

const Group = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div role="group" aria-label={label}>
    <p className="mb-1.5 text-sm font-medium text-muted">{label}</p>
    {children}
  </div>
)
const TopBar = ({ title, onClose, onDelete }: { title: string; onClose: () => void; onDelete?: () => void }) => (
  <div className="mb-2 flex items-center justify-between">
    <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-full bg-card"><X size={20} aria-hidden /></button>
    <h1 className="font-bold">{title}</h1>
    {onDelete ? (
      <button type="button" aria-label="Delete" onClick={onDelete} className="grid size-11 place-items-center rounded-full bg-accent-soft text-accent-ink"><Trash2 size={18} aria-hidden /></button>
    ) : <span className="size-11" />}
  </div>
)

export function EditEntry({ kind, id }: { kind: string; id: string }) {
  const { expenses, transfers } = useApp()
  const expense = kind === 'expense' ? expenses.find((e) => e.id === id) : undefined
  const transfer = kind === 'transfer' ? transfers.find((t) => t.id === id) : undefined
  if (!expense && !transfer)
    return (
      <main className="mx-auto max-w-md px-5 pt-20 text-center">
        <p className="mb-4 text-muted">That entry has been deleted.</p>
        <Button onClick={() => go('/activity')}>Back to Activity</Button>
      </main>
    )
  return <EntryForm key={id} mode={transfer ? 'atm' : expense!.amount_minor < 0 ? 'refund' : 'expense'} expense={expense} transfer={transfer} />
}
