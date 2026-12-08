import { describe, expect, it } from 'vitest'
import { wholeMonthsBetween } from './dates'

describe('wholeMonthsBetween', () => {
  it('counts a month once its day-of-month is reached', () => {
    expect(wholeMonthsBetween('2023-09-01', '2025-09-01')).toBe(24)
    expect(wholeMonthsBetween('2023-09-01', '2025-08-31')).toBe(23)
    expect(wholeMonthsBetween('2023-09-15', '2023-10-14')).toBe(0)
    expect(wholeMonthsBetween('2023-09-15', '2023-10-15')).toBe(1)
  })
  it('handles a start on the 31st and short months', () => {
    expect(wholeMonthsBetween('2024-01-31', '2024-02-29')).toBe(1)
    expect(wholeMonthsBetween('2023-01-31', '2023-02-28')).toBe(1)
    expect(wholeMonthsBetween('2023-01-31', '2023-02-27')).toBe(0)
  })
  it('returns 0 for the same day or a reversed range', () => {
    expect(wholeMonthsBetween('2024-05-05', '2024-05-05')).toBe(0)
    expect(wholeMonthsBetween('2025-01-01', '2024-01-01')).toBe(0)
  })
  it('rejects malformed dates', () => {
    expect(() => wholeMonthsBetween('2024/01/01', '2024-02-01')).toThrow()
    expect(() => wholeMonthsBetween('2024-13-01', '2024-02-01')).toThrow()
    expect(() => wholeMonthsBetween('2023-02-29', '2024-02-01')).toThrow()
  })
})
