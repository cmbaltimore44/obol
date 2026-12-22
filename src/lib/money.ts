/** All money is integer minor units (cents/pence). Rates are integer micro-USD per 1 unit. */
export const CURRENCIES = ['GBP', 'EUR', 'USD'] as const
export type Currency = (typeof CURRENCIES)[number]

export const SYMBOL: Record<Currency, string> = { GBP: '£', EUR: '€', USD: '$' }
export const USD_RATE = 1_000_000
export const MAX_MINOR = 99_999_999

/** "1,234.50" has thousands commas; "13,55" has a decimal comma. Anything else with a comma is left to fail. */
function normalizeCommas(text: string): string {
  const t = text.trim()
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) return t.replace(/,/g, '')
  return /^\d*,\d{0,2}$/.test(t) ? t.replace(',', '.') : t
}

/** Parse a non-negative typed amount without floating point. Returns null if it isn't one. */
export function parseAmount(text: string): number | null {
  const m = /^(\d*)(?:\.(\d{0,2}))?$/.exec(normalizeCommas(text))
  if (!m || (!m[1] && !m[2])) return null
  const minor = Number(m[1] || '0') * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return minor <= MAX_MINOR ? minor : null
}

/** Plain decimal text for inputs and CSV, e.g. -1250 -> "-12.50". */
export function toDecimal(minor: number): string {
  const abs = Math.abs(minor)
  return `${minor < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Convert to USD cents, rounding half away from zero so a refund exactly cancels a purchase. */
export function toUsdCents(minor: number, rateMicros: number): number {
  const product = Math.abs(minor) * rateMicros
  const cents = Math.floor((product + 500_000) / 1_000_000)
  return minor < 0 && cents !== 0 ? -cents : cents
}

/** Parse "1.34" into 1340000. Up to six decimals; must be above zero. */
export function parseRate(text: string): number | null {
  // A rate never needs a thousands separator, so a lone comma is always the decimal point.
  const m = /^(\d{0,4})(?:[.,](\d{0,6}))?$/.exec(text.trim())
  if (!m || (!m[1] && !m[2])) return null
  const micros = Number(m[1] || '0') * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0'))
  return micros > 0 ? micros : null
}

export function rateToText(micros: number): string {
  const frac = String(micros % 1_000_000).padStart(6, '0').replace(/0+$/, '').padEnd(2, '0')
  return `${Math.floor(micros / 1_000_000)}.${frac}`
}

export function moneyParts(minor: number, currency: Currency) {
  const abs = Math.abs(minor)
  return {
    sign: minor < 0 ? '−' : '',
    symbol: SYMBOL[currency],
    whole: Math.floor(abs / 100).toLocaleString('en-US'),
    frac: `.${String(abs % 100).padStart(2, '0')}`,
  }
}

export function formatMoney(minor: number, currency: Currency = 'USD', opts?: { round?: boolean }): string {
  if (opts?.round) {
    const units = Math.round(Math.abs(minor) / 100)
    return `${minor < 0 && units ? '−' : ''}${SYMBOL[currency]}${units.toLocaleString('en-US')}`
  }
  const p = moneyParts(minor, currency)
  return p.sign + p.symbol + p.whole + p.frac
}
