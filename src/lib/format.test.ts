import { describe, expect, it } from 'vitest'
import { centsToInput, formatDate, formatMoney, formatUtc, parseMoneyToCents, shortHash } from './format'

describe('formatMoney', () => {
  it('uses Indian grouping and drops zero paise', () => {
    expect(formatMoney(1_800_000)).toBe('₹18,000')
    expect(formatMoney(12_000_000)).toBe('₹1,20,000')
    expect(formatMoney(12_345_050)).toBe('₹1,23,450.50')
    expect(formatMoney(0)).toBe('₹0')
  })
  it('keeps the sign of a negative balance', () => {
    expect(formatMoney(-60_000)).toMatch(/^-₹600$/)
  })
})

describe('parseMoneyToCents', () => {
  it('parses rupees typed by a person', () => {
    expect(parseMoneyToCents('18,000')).toBe(1_800_000)
    expect(parseMoneyToCents('₹ 1,20,000')).toBe(12_000_000)
    expect(parseMoneyToCents('2550.5')).toBe(255_050)
    expect(parseMoneyToCents('0')).toBe(0)
  })
  it('rejects anything else', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e5', '12.']) expect(parseMoneyToCents(bad)).toBeUndefined()
  })
  it('round-trips through centsToInput', () => {
    for (const cents of [0, 5, 100, 255_050, 1_800_000]) expect(parseMoneyToCents(centsToInput(cents))).toBe(cents)
  })
})

describe('date helpers', () => {
  it('formats UTC instants without using the viewer zone', () => {
    expect(formatUtc('2025-09-01T09:05:30.000Z')).toBe('01 Sep 2025, 09:05 UTC')
    expect(formatDate('2023-09-01')).toBe('01 Sep 2023')
    expect(formatUtc('nope')).toBe('nope')
  })
  it('shortens hashes', () => {
    expect(shortHash('ba7816bf8f01cfea414140de5dae2223')).toBe('ba7816bf8f01…')
  })
})
