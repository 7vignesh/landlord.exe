import type { IsoDate } from './types'

export class AuditInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuditInputError'
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

interface Ymd {
  y: number
  m: number
  d: number
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
  return [4, 6, 9, 11].includes(m) ? 30 : 31
}

export function parseIsoDate(value: IsoDate): Ymd {
  const match = ISO_DATE.exec(value)
  if (!match) throw new AuditInputError(`Invalid date "${value}": expected YYYY-MM-DD`)
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    throw new AuditInputError(`Invalid calendar date "${value}"`)
  }
  return { y, m, d }
}

/**
 * Whole calendar months from `start` to `end` (a month counts once its day-of-month is reached).
 * 2023-09-01 to 2025-08-31 is 23 months; 2023-09-01 to 2025-09-01 is 24. Never negative.
 * A start on the 31st counts a short month as complete on its last day.
 */
export function wholeMonthsBetween(startISO: IsoDate, endISO: IsoDate): number {
  const s = parseIsoDate(startISO)
  const e = parseIsoDate(endISO)
  let months = (e.y - s.y) * 12 + (e.m - s.m)
  const anchorDay = Math.min(s.d, daysInMonth(e.y, e.m))
  if (e.d < anchorDay) months -= 1
  return Math.max(0, months)
}

export function isBefore(aISO: IsoDate, bISO: IsoDate): boolean {
  parseIsoDate(aISO)
  parseIsoDate(bISO)
  return aISO < bISO
}
