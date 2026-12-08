/** Display formatting. Money is stored as integer paise/cents and only formatted here. */

const WHOLE = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 })
const FRACTIONAL = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 1800000 -> "₹18,000"; 12345050 -> "₹1,23,450.50". Negative amounts keep their sign. */
export function formatMoney(cents: number): string {
  const whole = cents % 100 === 0
  return (whole ? WHOLE : FRACTIONAL).format(cents / 100)
}

/** Rupees typed by a user ("18,000" or "1234.5") to integer paise, or undefined when invalid. */
export function parseMoneyToCents(input: string): number | undefined {
  const cleaned = input.replace(/[₹,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return undefined
  const [whole, frac = ''] = cleaned.split('.')
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : undefined
}

/** Integer paise to the plain number a form field shows: 1800000 -> "18000", 12345050 -> "123450.50". */
export function centsToInput(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2025-09-01T09:05:30.000Z" -> "01 Sep 2025, 09:05 UTC". Always UTC, never the viewer's zone. */
export function formatUtc(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`
}

/** "2025-09-01" -> "01 Sep 2025". */
export function formatDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate)
  return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : isoDate
}

export function shortHash(hex: string, length = 12): string {
  return hex.length > length ? `${hex.slice(0, length)}…` : hex
}
