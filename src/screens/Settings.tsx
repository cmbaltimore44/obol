import { ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { saveUser, useApp, useSettings } from '../app'
import { updateRow } from '../db/db'
import { expensesCsv, transfersCsv } from '../lib/csv'
import { isValidDate } from '../lib/dates'
import { saveFile } from '../lib/download'
import { formatMoney, parseRate, rateToText } from '../lib/money'
import { forgetSession } from '../sync/supabase'
import { Button, Card, Empty, Field, MoneyField, PageTitle, SavedField, Sheet, useSave } from '../ui/kit'
import { ItemSheet, type ListKind, type ListRow } from '../ui/sheets'
import { SyncPill } from '../ui/SyncPill'

const LISTS: Record<string, { kind: ListKind; title: string; add: string }> = {
  cards: { kind: 'payment_methods', title: 'Cards & cash', add: 'Add card' },
  categories: { kind: 'categories', title: 'Categories', add: 'Add category' },
  trips: { kind: 'trips', title: 'Trips', add: 'Add trip' },
}

export function SettingsScreen({ sub }: { sub?: string }) {
  return sub && LISTS[sub] ? <ListScreen {...LISTS[sub]} /> : <Main />
}

function Main() {
  const app = useApp()
  const { db, categories, methods, trips, expenses, transfers, outbox, syncState, lastSync, user, today } = app
  const s = useSettings()
  const [signingOut, setSigningOut] = useState(false)
  const failed = outbox.filter((o) => o.error)
  const active = (l: { archived: boolean }[]) => l.filter((x) => !x.archived).length
  const set = (patch: Partial<typeof s>) => updateRow(db, 'settings', s.id, patch)
  const counts: Record<string, number> = { cards: active(methods), categories: active(categories), trips: active(trips) }
  const exportExpenses = () => void saveFile(`obol-expenses-${today}.csv`, expensesCsv(expenses, { categories, methods, trips }))
  const exportTransfers = () => void saveFile(`obol-transfers-${today}.csv`, transfersCsv(transfers, { methods }))

  return (
    <>
      <PageTitle>Settings</PageTitle>
      <div className="space-y-3">
        <Card className="py-2">
          {Object.entries(LISTS).map(([path, l]) => (
            <a key={path} href={`#/settings/${path}`} className="flex min-h-14 items-center justify-between border-line not-last:border-b">
              <span className="font-semibold">{l.title}</span>
              <span className="flex items-center gap-2 text-muted">{counts[path]}<ChevronRight size={18} aria-hidden /></span>
            </a>
          ))}
        </Card>
        <Card className="space-y-4">
          <h2 className="text-lg font-bold">Budgets</h2>
          <MoneyField label="Total budget (USD)" hint="Everything you enter counts toward this." value={s.total_budget_cents} onSave={(n) => set({ total_budget_cents: n })} />
          <MoneyField label="Weekly everyday budget (USD)" hint="Changing this updates past weeks too." value={s.weekly_budget_cents} onSave={(n) => set({ weekly_budget_cents: n })} />
        </Card>
        <Card className="space-y-4">
          <div>
            <h2 className="text-lg font-bold">Exchange rates</h2>
            <p className="text-sm text-muted">Used for new entries. Saved entries keep the rate they were added with.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <SavedField label="£1 in USD" value={s.gbp_rate_micros} parse={parseRate} format={rateToText} invalid="Enter a rate like 1.34" onSave={(n) => set({ gbp_rate_micros: n })} />
            <SavedField label="€1 in USD" value={s.eur_rate_micros} parse={parseRate} format={rateToText} invalid="Enter a rate like 1.14" onSave={(n) => set({ eur_rate_micros: n })} />
          </div>
        </Card>
        <Card className="space-y-4">
          <h2 className="text-lg font-bold">Semester</h2>
          <SemesterDates start={s.semester_start} end={s.semester_end} onSave={(semester_start, semester_end) => set({ semester_start, semester_end })} />
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">Export</h2>
          <Button variant="soft" className="w-full" onClick={exportExpenses}><Download size={18} aria-hidden /> Expenses (CSV)</Button>
          <Button variant="soft" className="w-full" onClick={exportTransfers}><Download size={18} aria-hidden /> Withdrawals (CSV)</Button>
        </Card>
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Sync</h2>
            <SyncPill className="bg-canvas" />
          </div>
          <p className="text-sm text-muted">
            {outbox.length ? `${outbox.length} ${outbox.length === 1 ? 'change' : 'changes'} saved on this device, waiting to sync.` : 'Everything is synced.'}
            {lastSync && ` Last synced ${new Date(lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`}
          </p>
          {syncState.message && <p className="text-sm text-accent-ink">{syncState.message}</p>}
          {failed.map((f) => <p key={f.key} className="text-sm break-words text-accent-ink">{f.table.replace('_', ' ')}: {f.error}</p>)}
        </Card>
        <Card>
          <p className="mb-3 truncate text-muted">{user.email}</p>
          <Button variant="soft" className="w-full" onClick={() => setSigningOut(true)}>Sign out</Button>
        </Card>
      </div>
      {signingOut && <SignOutSheet onClose={() => setSigningOut(false)} onExport={exportExpenses} />}
    </>
  )
}

/** Holds what you typed until both dates make sense together, then saves them as a pair. */
function SemesterDates({ start, end, onSave }: { start: string; end: string; onSave: (start: string, end: string) => Promise<unknown> }) {
  const run = useSave()
  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(end)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setFrom(start); setTo(end); setError(null) }, [start, end])
  function commit() {
    if (!isValidDate(from) || !isValidDate(to)) return setError('Enter both dates.')
    if (from > to) return setError('Not saved: the start is after the end. Change the other date too.')
    setError(null)
    if (from !== start || to !== end) void run(() => onSave(from, to)).then((ok) => { if (!ok) { setFrom(start); setTo(end) } })
  }
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts" type="date" value={from} aria-invalid={Boolean(error)} onChange={(e) => setFrom(e.target.value)} onBlur={commit} />
        <Field label="Ends" type="date" value={to} aria-invalid={Boolean(error)} onChange={(e) => setTo(e.target.value)} onBlur={commit} />
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-accent-ink">{error}</p>}
    </div>
  )
}

function SignOutSheet({ onClose, onExport }: { onClose: () => void; onExport: () => void }) {
  const { outbox, sync, db } = useApp()
  const n = outbox.length
  async function out() {
    await forgetSession()
    sync.stop()
    // Re-check at the last moment: the local copy is erased only when the server has everything.
    const clean = (await db.outbox.count()) === 0
    saveUser(null)
    if (clean) await db.delete().catch(() => undefined)
    window.location.hash = '/'
    window.location.reload()
  }
  return (
    <Sheet title="Sign out?" onClose={onClose}>
      {n ? (
        <div className="space-y-3">
          <p className="text-muted">
            {n} {n === 1 ? "change hasn't" : "changes haven't"} synced yet. Sync first if you can. If you sign out anyway, they stay on this device and sync when you sign back in here.
          </p>
          <Button className="w-full" onClick={() => void sync.sync()}>Sync now</Button>
          <Button variant="soft" className="w-full" onClick={onExport}>Export expenses</Button>
          <Button variant="danger" className="w-full" onClick={() => void out()}>Sign out anyway</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-muted">Everything is synced. You'll need a connection to sign back in.</p>
          <Button className="w-full" onClick={() => void out()}>Sign out</Button>
        </div>
      )}
    </Sheet>
  )
}

function ListScreen({ kind, title, add }: { kind: ListKind; title: string; add: string }) {
  const { categories, methods, trips } = useApp()
  const rows: ListRow[] = kind === 'categories' ? categories : kind === 'trips' ? trips : methods
  const [open, setOpen] = useState<ListRow | 'new' | null>(null)
  const groups = [
    { label: null, list: rows.filter((r) => !r.archived) },
    { label: 'Archived', list: rows.filter((r) => r.archived) },
  ]
  const detail = (r: ListRow) =>
    'is_everyday' in r ? (r.is_everyday ? 'Everyday' : 'Travel') : 'kind' in r ? r.kind : r.budget_cents === null ? 'No budget' : formatMoney(r.budget_cents)
  return (
    <>
      <a href="#/settings" className="mb-1 -ml-1 inline-flex min-h-11 items-center gap-1 font-medium text-muted"><ChevronLeft size={18} aria-hidden /> Settings</a>
      <PageTitle>{title}</PageTitle>
      {!rows.length && <Empty>No {title.toLowerCase()} yet.</Empty>}
      {groups.map(({ label, list }) => list.length > 0 && (
        <div key={label ?? 'active'} className="mb-4">
          {label && <h2 className="mb-2 px-1 text-sm font-medium text-muted">{label}</h2>}
          <Card className="divide-y divide-line py-1.5">
            {list.map((r) => (
              <button key={r.id} type="button" onClick={() => setOpen(r)} className="flex min-h-14 w-full items-center justify-between gap-3 text-left">
                <span className="truncate font-semibold">{r.name}</span>
                <span className="flex shrink-0 items-center gap-2 text-sm text-muted capitalize">{detail(r)}<ChevronRight size={18} aria-hidden /></span>
              </button>
            ))}
          </Card>
        </div>
      ))}
      <Button className="mt-1 w-full" onClick={() => setOpen('new')}><Plus size={18} aria-hidden /> {add}</Button>
      {open && <ItemSheet kind={kind} row={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
    </>
  )
}
