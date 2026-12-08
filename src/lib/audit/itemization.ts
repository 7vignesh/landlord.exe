import type { AuditResult, Cents, ClaimResult, ItemizationGap } from './types'

export interface ItemizationRequestOptions {
  landlordName?: string
  tenantName?: string
  /** For example "Unit 4B, 12 Example Street". */
  propertyLabel?: string
  /** Shown as "by <date>". Pass it in; the generator never reads a clock. */
  replyByISO?: string
  currencySymbol?: string
  /** Overrides the amount formatter, for example Indian digit grouping. Takes precedence over currencySymbol. */
  format?: (cents: Cents) => string
}

export interface ItemizationRequest {
  subject: string
  body: string
  /** Ids of the claims the message asks about, in order. */
  claimIds: readonly string[]
}

/** 123456 -> "$1,234.56". Integer arithmetic only, so the output never depends on locale. */
export function formatCents(cents: Cents, symbol = '$'): string {
  const negative = cents < 0
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${symbol}${grouped}.${frac}`
}

function gapText(gap: ItemizationGap, claim: ClaimResult, fmt: (cents: Cents) => string): string {
  switch (gap) {
    case 'invoice_reference':
      return 'a copy of the invoice or receipt (or its reference number)'
    case 'invoice_total':
      return 'the invoice total'
    case 'invoice_total_mismatch':
      return `an explanation of the difference between the invoice total (${fmt(claim.itemization?.invoiceTotalCents ?? 0)}) and the amount claimed (${fmt(claim.claimedCents)})`
  }
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/**
 * Polite, factual request for itemization of the claims the audit marked `disputed_unitemized`.
 * Returns null when there is nothing to ask for. Pure: the same result always gives the same text.
 */
export function buildItemizationRequest(
  result: AuditResult,
  options: ItemizationRequestOptions = {},
): ItemizationRequest | null {
  const symbol = options.currencySymbol ?? '$'
  const fmt = options.format ?? ((cents: Cents) => formatCents(cents, symbol))
  const pending = result.claims.filter((c) => c.outcome === 'disputed_unitemized')
  if (pending.length === 0) return null

  const greeting = options.landlordName ? `Hello ${options.landlordName},` : 'Hello,'
  const property = options.propertyLabel ? ` for ${options.propertyLabel}` : ''
  const plural = pending.length > 1

  const lines = pending.map((claim, index) => {
    const missing = joinList((claim.itemization?.missing ?? []).map((gap) => gapText(gap, claim, fmt)))
    return `${index + 1}. ${claim.description} (${fmt(claim.claimedCents)}): could you please send ${missing}?`
  })

  const reply = options.replyByISO ? ` I would be grateful for a reply by ${options.replyByISO}.` : ''
  const body = [
    greeting,
    '',
    `Thank you for sending the proposed deductions from my security deposit${property}. I would like to settle this quickly and fairly.`,
    '',
    `To review ${plural ? 'the following charges' : 'the following charge'}, I need an itemized invoice or receipt ${plural ? 'for each' : 'for it'}:`,
    '',
    ...lines,
    '',
    `Photos or scans of the receipts are fine.${reply} Once I have ${plural ? 'them' : 'it'}, I will review ${plural ? 'the charges' : 'the charge'} promptly and respond.`,
    '',
    'Thank you for your help.',
    options.tenantName ?? '',
  ]
    .join('\n')
    .trimEnd()

  return {
    subject: `Request for itemized invoice${plural ? 's' : ''}: security deposit deductions`,
    body,
    claimIds: pending.map((c) => c.claimId),
  }
}
