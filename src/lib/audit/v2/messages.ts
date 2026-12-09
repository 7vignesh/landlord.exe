/**
 * Messages the tenant can send. Factual and courteous; no threats, no legal conclusions, no predictions.
 * Pure: the same result and options always give the same text.
 */
import { formatCents } from '../itemization'
import { explain, type Money } from './describe'
import type { AssessmentResult, ClaimAssessment, MissingCode } from './types'

export interface MessageOptions {
  landlordName?: string
  tenantName?: string
  propertyLabel?: string
  /** Shown as "by <date>". Passed in; nothing here reads a clock. */
  replyByISO?: string
  format?: Money
}

export interface Message {
  subject: string
  body: string
  claimIds: readonly string[]
}

const ASK: Partial<Record<MissingCode, string>> = {
  invoice_reference: 'a copy of the invoice or receipt (or its reference number)',
  invoice_total: 'the invoice total',
  invoice_matching_total: 'an explanation of the difference between the invoice total and the amount charged',
}

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

const greeting = (o: MessageOptions) => (o.landlordName ? `Hello ${o.landlordName},` : 'Hello,')
const property = (o: MessageOptions) => (o.propertyLabel ? ` for ${o.propertyLabel}` : '')

/** A request for itemized invoices for pending charges. Returns null when nothing is pending. */
export function buildItemizationRequest(result: AssessmentResult, options: MessageOptions & { claimIds?: readonly string[] } = {}): Message | null {
  const fmt = options.format ?? ((c: number) => formatCents(c))
  const pending = result.claims.filter((c) => c.status === 'documentation_pending' && (!options.claimIds || options.claimIds.includes(c.claimId)))
  if (pending.length === 0) return null
  const plural = pending.length > 1
  const lines = pending.map((c, i) => {
    const asks = c.missing.filter((m) => m.required).map((m) => ASK[m.code]).filter((x): x is string => Boolean(x))
    return `${i + 1}. ${c.description} (${fmt(c.claimedCents)}): could you please send ${list(asks)}?`
  })
  const reply = options.replyByISO ? ` I would be grateful for a reply by ${options.replyByISO}.` : ''
  const body = [
    greeting(options),
    '',
    `Thank you for sending the proposed deductions from my security deposit${property(options)}. I would like to settle this quickly and fairly.`,
    '',
    `To review ${plural ? 'the following charges' : 'the following charge'}, I need an itemized invoice or receipt ${plural ? 'for each' : 'for it'}:`,
    '',
    ...lines,
    '',
    `Photos or scans are fine.${reply} Once I have ${plural ? 'them' : 'it'}, I will review ${plural ? 'the charges' : 'the charge'} promptly and respond.`,
    '',
    'Thank you.',
    options.tenantName ?? '',
  ]
    .join('\n')
    .trimEnd()
  return { subject: `Request for itemized invoice${plural ? 's' : ''}: security deposit deductions`, body, claimIds: pending.map((c) => c.claimId) }
}

/** A settlement proposal that states the range and what it depends on. */
export function buildSettlementProposal(result: AssessmentResult, options: MessageOptions = {}): Message {
  const fmt = options.format ?? ((c: number) => formatCents(c))
  const t = result.totals
  const accepted = result.claims.filter((c) => c.status === 'documented' && c.supportedCents > 0)
  const questioned = result.claims.filter((c) => c.status === 'contradicted_by_move_in_evidence' || c.status === 'not_supported_by_age_assumption')
  const pending = result.claims.filter((c) => c.status === 'documentation_pending')
  const reduced = (c: ClaimAssessment) => c.supportedCents < c.claimedCents

  const s: string[] = [
    greeting(options),
    '',
    `Thank you for sending the proposed deductions from my security deposit${property(options)}. I have compared each charge with my photos, documents and the tenancy dates, and I would like to settle this fairly.`,
  ]
  if (accepted.length) {
    s.push('', 'Charges I accept:')
    for (const c of accepted) s.push(`- ${c.description}: ${fmt(c.supportedCents)}${reduced(c) ? ` (of ${fmt(c.claimedCents)} claimed, allowing for the item's age)` : ''}`)
  }
  if (questioned.length) {
    s.push('', 'Charges I ask you to reconsider:')
    for (const c of questioned) s.push(`- ${c.description} (${fmt(c.claimedCents)}): ${explain(c, fmt)}`)
  }
  if (pending.length) {
    s.push('', 'Charges I can review once I have an itemized invoice:')
    for (const c of pending) s.push(`- ${c.description}: ${fmt(c.claimedCents)}`)
  }
  s.push('')
  if (pending.length === 0) {
    s.push(
      t.refundIfOnlyDocumentedCents >= 0
        ? `On this basis I propose deductions of ${fmt(t.supportedCents)} and the return of ${fmt(t.refundIfOnlyDocumentedCents)} of the ${fmt(t.depositCents)} deposit.`
        : `On this basis the deductions I accept (${fmt(t.supportedCents)}) are ${fmt(-t.refundIfOnlyDocumentedCents)} more than the ${fmt(t.depositCents)} deposit.`,
    )
  } else {
    s.push(
      `On this basis I propose deductions of ${fmt(t.supportedCents)} now, and the return of ${fmt(Math.max(0, t.refundIfOnlyDocumentedCents))} of the ${fmt(t.depositCents)} deposit. ` +
        `If matching invoices arrive for every charge above, the deductions would be at most ${fmt(t.supportedCents + t.pendingCents)}, and ${fmt(Math.max(0, t.refundIfPendingAllowedCents))} would be returned.`,
    )
  }
  s.push(
    '',
    'The photos and documents, their SHA-256 fingerprints and the line-by-line calculation are in the attached report and evidence bundle, so every figure can be checked. I am happy to talk it through.',
    '',
    'Thank you.',
    options.tenantName ?? '',
  )
  return { subject: 'Proposed settlement of security deposit', body: s.join('\n').trimEnd(), claimIds: result.claims.map((c) => c.claimId) }
}
