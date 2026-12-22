/** Calendar dates are 'YYYY-MM-DD' strings. Arithmetic is done in UTC so DST can't shift a day. */
export type IsoDate = string
const DAY = 86_400_000

const toUtc = (d: IsoDate) => {
  const [y, m, day] = d.split('-').map(Number)
  return Date.UTC(y, m - 1, day)
}
const fromUtc = (t: number): IsoDate => new Date(t).toISOString().slice(0, 10)

/** Today on the phone's own clock and time zone. */
export function today(now = new Date()): IsoDate {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
export const addDays = (d: IsoDate, n: number): IsoDate => fromUtc(toUtc(d) + n * DAY)
/** Monday of the week containing d. */
export function weekStart(d: IsoDate): IsoDate {
  const dow = (new Date(toUtc(d)).getUTCDay() + 6) % 7
  return addDays(d, -dow)
}
export const weekDays = (start: IsoDate): IsoDate[] => Array.from({ length: 7 }, (_, i) => addDays(start, i))

/** Mondays of every week touching the range, inclusive. */
export function weeksInRange(start: IsoDate, end: IsoDate): IsoDate[] {
  const out: IsoDate[] = []
  for (let w = weekStart(start); w <= end; w = addDays(w, 7)) out.push(w)
  return out
}
export function isValidDate(d: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(toUtc(d)) && fromUtc(toUtc(d)) === d
}
export function formatDate(d: IsoDate, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }): string {
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(toUtc(d))
}
export function dayLabel(d: IsoDate, now: IsoDate): string {
  if (d === now) return 'Today'
  if (d === addDays(now, -1)) return 'Yesterday'
  return formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })
}
