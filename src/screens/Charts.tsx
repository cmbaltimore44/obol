import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Bar, BarChart, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp, useSettings } from '../app'
import { dailyTotals, everydayOnly, inRange, semesterWeeks, sumUsd, totalsBy, tripTotals } from '../lib/calc'
import { addDays, formatDate, weekStart } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { BudgetDots, BudgetText, Card, Empty, Money, PageTitle, Segmented } from '../ui/kit'

const INK = '#141413'
const ACCENT = '#f4511e'
const AXIS = { fill: '#65635e', fontSize: 13 }
type Tab = 'week' | 'semester' | 'breakdown' | 'trips'

export default function Charts() {
  const [tab, setTab] = useState<Tab>('week')
  return (
    <>
      <PageTitle>Charts</PageTitle>
      <div className="mb-4">
        <Segmented label="Chart" value={tab} onChange={setTab} options={[
          { value: 'week', label: 'Week' }, { value: 'semester', label: 'Semester' }, { value: 'breakdown', label: 'Split' }, { value: 'trips', label: 'Trips' },
        ]} />
      </div>
      {tab === 'week' && <Week />}
      {tab === 'semester' && <Semester />}
      {tab === 'breakdown' && <Breakdown />}
      {tab === 'trips' && <Trips />}
    </>
  )
}

const Tip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: { tip: string; cents: number } }[] }) => {
  const d = active ? payload?.[0]?.payload : undefined
  return d ? <div className="num rounded-xl bg-ink px-3 py-2 text-sm text-white">{d.tip}<br /><b>{formatMoney(d.cents)}</b></div> : null
}
const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <details className="mt-3">
    <summary className="flex min-h-11 items-center text-sm font-medium text-muted">Show as table</summary>
    <table className="num w-full text-sm">
      <thead><tr>{head.map((h, i) => <th key={h} className={`py-1.5 font-medium text-muted ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className={`py-2 ${j ? 'text-right' : ''}`}>{c}</td>)}</tr>)}</tbody>
    </table>
  </details>
)

/** A bar drawn as a stack of dots. */
function DotBar({ x = 0, y = 0, width = 0, height = 0, fill }: { x?: number; y?: number; width?: number; height?: number; fill?: string }) {
  if (height <= 0) return null
  const step = 7
  const cols = Math.max(1, Math.min(4, Math.floor(width / step)))
  const rows = Math.max(1, Math.round(height / step))
  const left = x + (width - (cols - 1) * step) / 2
  return (
    <g fill={fill}>
      {Array.from({ length: rows * cols }, (_, i) => (
        <circle key={i} cx={left + (i % cols) * step} cy={y + height - step / 2 - Math.floor(i / cols) * step} r={2.6} />
      ))}
    </g>
  )
}

function Week() {
  const { expenses, categories, today } = useApp()
  const s = useSettings()
  const [start, setStart] = useState(weekStart(today))
  const everyday = everydayOnly(expenses, categories)
  const days = dailyTotals(everyday, start).map((d) => ({
    ...d, bar: Math.max(0, d.cents), day: formatDate(d.date, { weekday: 'short' }), tip: formatDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' }),
    label: d.cents ? formatMoney(d.cents, 'USD', { round: true }) : '',
  }))
  const total = days.reduce((n, d) => n + d.cents, 0)
  const arrow = 'grid size-11 place-items-center rounded-full bg-canvas'
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" aria-label="Previous week" className={arrow} onClick={() => setStart(addDays(start, -7))}><ChevronLeft size={20} aria-hidden /></button>
        <h2 className="font-semibold">{start === weekStart(today) ? 'This week' : `${formatDate(start)} – ${formatDate(addDays(start, 6))}`}</h2>
        <button type="button" aria-label="Next week" className={arrow} onClick={() => setStart(addDays(start, 7))}><ChevronRight size={20} aria-hidden /></button>
      </div>
      <p className="text-sm text-muted">Everyday spending</p>
      <Money minor={total} className="text-4xl font-semibold" />
      <p className="num mt-1 mb-4 text-[15px]"><BudgetText spent={total} budget={s.weekly_budget_cents} /> <span className="text-muted">of {formatMoney(s.weekly_budget_cents)}</span></p>
      <div role="img" aria-label={`Daily spending: ${days.map((d) => `${d.day} ${formatMoney(d.cents)}`).join(', ')}`}>
        <ResponsiveContainer width="100%" height={210}>
          <BarChart data={days} margin={{ top: 24, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <XAxis dataKey="day" axisLine={false} tickLine={false} tick={AXIS} interval={0} />
            <YAxis hide domain={[0, (max: number) => Math.max(max, 1000)]} />
            <Tooltip content={<Tip />} cursor={{ fill: '#f3f2ef', radius: 12 }} />
            <Bar dataKey="bar" shape={<DotBar />} isAnimationActive={false}>
              {days.map((d) => <Cell key={d.date} fill={d.date === today ? ACCENT : INK} />)}
              <LabelList dataKey="label" position="top" style={{ fill: INK, fontSize: 13, fontWeight: 600 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {days.some((d) => d.date === today) && <p className="mt-2 flex items-center gap-2 text-sm text-muted"><span className="size-2 rounded-full bg-accent" /> Today</p>}
      <Table head={['Day', 'Spent']} rows={days.map((d) => [d.tip, formatMoney(d.cents)])} />
    </Card>
  )
}

function Semester() {
  const { expenses, categories, today } = useApp()
  const s = useSettings()
  const budget = s.weekly_budget_cents
  const weeks = semesterWeeks(everydayOnly(expenses, categories), s).map((w) => ({
    ...w, bar: Math.max(0, w.cents), over: w.cents > budget, tip: `Week of ${formatDate(w.start)}`, tick: formatDate(w.start),
  }))
  const over = weeks.filter((w) => w.over).length
  const total = sumUsd(expenses)
  return (
    <div className="space-y-3">
      <Card>
        <h2 className="font-semibold">Everyday spending by week</h2>
        <p className="mb-4 flex items-center gap-1.5 text-[15px] text-muted">
          {over > 0 ? <><AlertTriangle size={16} aria-hidden className="text-accent-ink" /><span className="font-semibold text-accent-ink">{over} {over === 1 ? 'week' : 'weeks'} over budget</span></> : 'No weeks over budget'}
        </p>
        <div role="img" aria-label={`Weekly spending against a budget of ${formatMoney(budget)}. ${over} weeks over. See the table below for figures.`}>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weeks} margin={{ top: 22, right: 0, bottom: 0, left: 0 }} barCategoryGap={2} accessibilityLayer={false}>
              <XAxis dataKey="tick" axisLine={false} tickLine={false} tick={AXIS} interval="preserveStartEnd" minTickGap={24} />
              <YAxis hide domain={[0, (max: number) => Math.max(max, budget * 1.15)]} />
              <Tooltip content={<Tip />} cursor={{ fill: '#f3f2ef' }} />
              <Bar dataKey="bar" radius={[4, 4, 0, 0]} maxBarSize={14} isAnimationActive={false}>
                {weeks.map((w) => <Cell key={w.start} fill={w.over ? ACCENT : INK} />)}
              </Bar>
              <ReferenceLine y={budget} stroke="#65635e" strokeDasharray="4 4" label={{ value: `Budget ${formatMoney(budget, 'USD', { round: true })}`, position: 'insideTopRight', dy: -20, fill: '#65635e', fontSize: 13 }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex gap-4 text-sm text-muted">
          <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-ink" /> Within budget</span>
          <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-accent" /> Over</span>
        </div>
        <Table head={['Week of', 'Spent', 'Result']} rows={weeks.filter((w) => w.start <= today || w.cents).map((w) => [w.tick, formatMoney(w.cents), w.over ? `Over by ${formatMoney(w.cents - budget)}` : `${formatMoney(budget - w.cents)} left`])} />
      </Card>
      <Card>
        <h2 className="text-sm font-medium text-muted">Total budget, everything included</h2>
        <Money minor={total} className="mt-1 mb-4 block text-3xl font-semibold" />
        <BudgetDots spent={total} budget={s.total_budget_cents} />
        <p className="num mt-3 text-[15px]"><BudgetText spent={total} budget={s.total_budget_cents} /> <span className="text-muted">of {formatMoney(s.total_budget_cents)}</span></p>
      </Card>
    </div>
  )
}

function Breakdown() {
  const { expenses, categories, methods, today } = useApp()
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('month')
  const from = weekStart(today)
  const list = period === 'all' ? expenses
    : period === 'month' ? expenses.filter((e) => e.spent_on.slice(0, 7) === today.slice(0, 7))
    : inRange(expenses, from, addDays(from, 6))
  return (
    <div className="space-y-3">
      <Segmented label="Period" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'all', label: 'All' }]} />
      <div className="px-1 pt-2">
        <p className="text-sm text-muted">All spending {period === 'all' ? 'so far' : `this ${period}`}, trips included</p>
        <Money minor={sumUsd(list)} className="text-4xl font-semibold" />
      </div>
      {list.length ? (
        <>
          <Bars title="By category" items={totalsBy(list, 'category_id')} names={categories} />
          <Bars title="By card" items={totalsBy(list, 'payment_method_id')} names={methods} />
        </>
      ) : <Empty>No spending in this period.</Empty>}
    </div>
  )
}
function Bars({ title, items, names }: { title: string; items: { id: string; cents: number }[]; names: { id: string; name: string }[] }) {
  const max = Math.max(1, ...items.map((i) => i.cents))
  const total = items.reduce((n, i) => n + i.cents, 0)
  return (
    <Card>
      <h2 className="mb-4 font-semibold">{title}</h2>
      <ul className="space-y-4">
        {items.map((i) => (
          <li key={i.id}>
            <div className="mb-1.5 flex justify-between gap-3 text-[15px]">
              <span className="truncate font-medium">{names.find((n) => n.id === i.id)?.name ?? 'Unknown'}</span>
              <span className="num shrink-0"><b className="font-semibold">{formatMoney(i.cents)}</b>{total > 0 && i.cents >= 0 && <span className="ml-2 inline-block w-10 text-right text-muted">{Math.round((i.cents / total) * 100)}%</span>}</span>
            </div>
            <div className="h-2 rounded-full bg-canvas"><div className="h-2 rounded-full bg-ink" style={{ width: `${Math.max(0, (i.cents / max) * 100)}%` }} /></div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Trips() {
  const { expenses, trips, categories } = useApp()
  const rows = tripTotals(expenses, trips).filter((t) => !t.trip.archived || t.cents)
  const travel = new Set(categories.filter((c) => !c.is_everyday).map((c) => c.id))
  const loose = sumUsd(expenses.filter((e) => !e.trip_id && travel.has(e.category_id)))
  return (
    <div className="space-y-3">
      {!rows.length && <Empty>No trips yet. Add one in Settings or while adding an expense.</Empty>}
      {rows.map(({ trip, cents }) => (
        <Card key={trip.id}>
          <h2 className="font-semibold">{trip.name}</h2>
          <Money minor={cents} className="mt-1 block text-3xl font-semibold" />
          {trip.budget_cents === null ? <p className="mt-1 text-[15px] text-muted">No budget set</p> : (
            <>
              <div className="mt-4"><BudgetDots spent={cents} budget={trip.budget_cents} /></div>
              <p className="num mt-3 text-[15px]"><BudgetText spent={cents} budget={trip.budget_cents} /> <span className="text-muted">of {formatMoney(trip.budget_cents)}</span></p>
            </>
          )}
        </Card>
      ))}
      {loose !== 0 && (
        <Card className="flex items-center justify-between gap-3">
          <span><span className="block font-semibold">Travel not on a trip</span><span className="block text-sm text-muted">Edit an expense to tag it.</span></span>
          <span className="num font-semibold">{formatMoney(loose)}</span>
        </Card>
      )}
    </div>
  )
}
