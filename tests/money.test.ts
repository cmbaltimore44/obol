import { describe, expect, it } from 'vitest'
import { formatMoney, parseAmount, parseRate, rateToText, toDecimal, toUsdCents } from '../src/lib/money'

describe('money', () => {
  it('parses typed amounts exactly', () => {
    expect(parseAmount('12.5')).toBe(1250)
    expect(parseAmount('0.29')).toBe(29)
    expect(parseAmount('.5')).toBe(50)
    expect(parseAmount('1,234.56')).toBe(123456)
    expect(parseAmount('19.99')).toBe(1999)
    for (const bad of ['', '.', 'abc', '1.234', '-5', '1e3', '99999999']) expect(parseAmount(bad)).toBeNull()
  })
  it('reads a decimal comma as a decimal point, never as nothing', () => {
    expect(parseAmount('13,55')).toBe(1355)
    expect(parseAmount('13,5')).toBe(1350)
    expect(parseAmount('1,234')).toBe(123400)
    expect(parseAmount('12,345.6')).toBe(1234560)
    for (const bad of ['1,2345', '12,34,56', '1.234,56', ',', '1,23.4']) expect(parseAmount(bad)).toBeNull()
    expect(parseRate('1,34')).toBe(1_340_000)
  })
  it('converts with integer math, rounding half away from zero', () => {
    expect(toUsdCents(1000, 1_340_000)).toBe(1340)
    expect(toUsdCents(1, 1_340_000)).toBe(1)
    expect(toUsdCents(25, 1_340_000)).toBe(34) // 33.5
    expect(toUsdCents(50, 1_150_000)).toBe(58) // 57.5, which floats often get wrong
  })
  it('makes a refund cancel its purchase for every amount', () => {
    for (let n = 1; n < 3000; n++) expect(toUsdCents(n, 1_337_457) + toUsdCents(-n, 1_337_457)).toBe(0)
  })
  it('round-trips rates and decimals', () => {
    expect(parseRate('1.34')).toBe(1_340_000)
    expect(rateToText(1_340_000)).toBe('1.34')
    expect(rateToText(1_337_457)).toBe('1.337457')
    expect(parseRate('0')).toBeNull()
    expect(toDecimal(-5)).toBe('-0.05')
  })
  it('formats', () => {
    expect(formatMoney(-123456, 'GBP')).toBe('−£1,234.56')
    expect(formatMoney(-20, 'USD', { round: true })).toBe('$0')
  })
})
