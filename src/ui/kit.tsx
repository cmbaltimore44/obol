import { AlertTriangle, X } from 'lucide-react'
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
} from 'react'
import { formatMoney, moneyParts, parseAmount, toDecimal, type Currency } from '../lib/money'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Large figure with quieter decimals. */
export function Money({ minor, currency = 'USD', className, fracClass = 'text-faint' }: {
  minor: number; currency?: Currency; className?: string; fracClass?: string
}) {
  const p = moneyParts(minor, currency)
  return (
    <span className={cx('num', className)}>
      {p.sign}{p.symbol}{p.whole}<span className={fracClass}>{p.frac}</span>
    </span>
  )
}

export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <section className={cx('rounded-card bg-card p-5', className)}>{children}</section>
)

export function Button({ variant = 'primary', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'soft' | 'danger'
}) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition active:scale-[0.98] disabled:opacity-45',
        variant === 'primary' && 'bg-ink text-white',
        variant === 'soft' && 'border border-line bg-card text-ink',
        variant === 'danger' && 'bg-accent-soft text-accent-ink',
        className,
      )}
    />
  )
}

export function Chip({ on, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      {...p}
      className={cx(
        'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition',
        on ? 'border-ink bg-ink text-white' : 'border-line bg-card text-ink',
        className,
      )}
    />
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full bg-line/70 p-1">
      {options.map((o) => (
        <button
          key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={cx('min-h-11 flex-1 rounded-full px-2 text-[15px] font-semibold transition', o.value === value ? 'bg-ink text-white' : 'text-muted')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, error, className, ...p }: InputHTMLAttributes<HTMLInputElement> & {
  label: string; hint?: string; error?: string | null
}) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-muted">{label}</label>
      <input
        id={id} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-d` : undefined} {...p}
        className="block min-h-12 w-full rounded-2xl border border-line bg-card px-4 text-ink placeholder:text-faint"
      />
      {(error || hint) && <p id={`${id}-d`} className={cx('mt-1.5 text-sm', error ? 'text-accent-ink' : 'text-muted')}>{error || hint}</p>}
    </div>
  )
}

export const SAVE_FAILED = "Couldn't save on this device. Try again."

/** Runs one local save at a time, so a double tap can't save twice, and never fails silently. */
export function useSave() {
  const busy = useRef(false)
  const toast = useToast()
  return useCallback(async (save: () => Promise<unknown>, onError?: (message: string) => void): Promise<boolean> => {
    if (busy.current) return false
    busy.current = true
    try {
      await save()
      return true
    } catch {
      if (onError) onError(SAVE_FAILED)
      else toast({ text: SAVE_FAILED })
      return false
    } finally {
      busy.current = false
    }
  }, [toast])
}

/** Text field that saves on blur when valid, and says so when not. */
export function SavedField({ value, parse, format, onSave, invalid, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  label: string; hint?: string; value: number; parse: (s: string) => number | null
  format: (n: number) => string; onSave: (n: number) => Promise<unknown>; invalid: string
}) {
  const run = useSave()
  const [text, setText] = useState(format(value))
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setText(format(value)); setError(null) }, [value]) // eslint-disable-line
  return (
    <Field
      {...p} inputMode="decimal" value={text} error={error} onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={() => {
        const n = parse(text)
        if (n === null) return setError(invalid)
        setError(null)
        setText(format(n))
        if (n !== value) void run(() => onSave(n)).then((ok) => { if (!ok) setText(format(value)) })
      }}
    />
  )
}
export const MoneyField = (p: { label: string; hint?: string; value: number; onSave: (n: number) => Promise<unknown> }) => (
  <SavedField {...p} parse={parseAmount} format={toDecimal} invalid="Enter an amount like 150 or 150.00" />
)

/** Budget progress as a row of dots, with the result always in words too. */
export function BudgetDots({ spent, budget, dark }: { spent: number; budget: number; dark?: boolean }) {
  const N = 24
  const share = budget > 0 ? spent / budget : spent > 0 ? 1 : 0
  const filled = Math.max(0, Math.min(N, spent > 0 ? Math.max(1, Math.round(share * N)) : 0))
  const over = spent > budget
  return (
    <div aria-hidden className="flex justify-between">
      {Array.from({ length: N }, (_, i) => (
        <span key={i} className={cx('size-2 rounded-full', i < filled
          ? over || dark ? 'bg-accent' : 'bg-ink'
          : dark ? 'bg-white/20' : 'bg-line')} />
      ))}
    </div>
  )
}
export function BudgetText({ spent, budget, dark }: { spent: number; budget: number; dark?: boolean }) {
  if (spent > budget)
    return (
      <span className={cx('inline-flex items-center gap-1.5 font-semibold', dark ? 'text-[#ff8a63]' : 'text-accent-ink')}>
        <AlertTriangle size={16} aria-hidden /> Over by {formatMoney(spent - budget)}
      </span>
    )
  return <span className="font-semibold">{formatMoney(budget - spent)} left</span>
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  // The dialog's own padding also reports the dialog as the target, so check where the tap landed.
  const pressedOutside = useRef(false)
  const outside = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }
  return (
    <dialog
      ref={ref} className="sheet" aria-label={title} onClose={onClose}
      onPointerDown={(e) => { pressedOutside.current = e.target === ref.current && outside(e) }}
      onClick={(e) => { if (e.target === ref.current && pressedOutside.current && outside(e)) ref.current.close() }}
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="grid size-11 place-items-center rounded-full bg-card">
          <X size={20} aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  )
}

interface ToastMsg { text: string; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(t: ToastMsg | null) => void>(() => undefined)
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((t: ToastMsg | null) => {
    clearTimeout(timer.current)
    setMsg(t)
    if (t) timer.current = setTimeout(() => setMsg(null), t.action ? 6000 : 3000)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4">
        {msg && (
          <div className="pointer-events-auto flex min-h-12 items-center gap-3 rounded-full bg-ink px-5 text-[15px] font-medium text-white shadow-lg">
            {msg.text}
            {msg.action && (
              <button type="button" className="min-h-11 px-2 font-bold text-[#ff8a63]" onClick={() => { setMsg(null); msg.action!.run() }}>
                {msg.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  )
}

export const PageTitle = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <header className="mb-5 flex min-h-11 items-center justify-between gap-3">
    <h1 className="text-[28px] font-bold tracking-tight">{children}</h1>
    {right}
  </header>
)
export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-card border border-dashed border-line px-5 py-8 text-center text-muted">{children}</p>
)
