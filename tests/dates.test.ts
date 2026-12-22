import { describe, expect, it } from 'vitest'
import { addDays, isValidDate, today, weekDays, weeksInRange, weekStart } from '../src/lib/dates'

describe('dates', () => {
  it('starts weeks on Monday', () => {
    expect(weekStart('2027-01-04')).toBe('2027-01-04')
    expect(weekStart('2027-01-10')).toBe('2027-01-04') // Sunday belongs to the week before
    expect(weekStart('2027-01-11')).toBe('2027-01-11')
    expect(weekStart('2027-01-01')).toBe('2026-12-28') // across the new year
  })
  it('is not shifted by UK clock changes', () => {
    expect(weekDays('2027-03-22')).toEqual([
      '2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28',
    ])
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29')
  })
  it('covers the semester in 21 weeks', () => {
    const w = weeksInRange('2027-01-04', '2027-05-30')
    expect([w.length, w[0], w.at(-1)]).toEqual([21, '2027-01-04', '2027-05-24'])
  })
  it('uses the local calendar day, not UTC', () => {
    expect(today(new Date(2027, 0, 10, 23, 59))).toBe('2027-01-10')
    expect(today(new Date(2027, 0, 11, 0, 1))).toBe('2027-01-11')
  })
  it('rejects impossible dates', () => {
    expect(isValidDate('2027-02-29')).toBe(false)
    expect(isValidDate('2027-02-28')).toBe(true)
  })
})
