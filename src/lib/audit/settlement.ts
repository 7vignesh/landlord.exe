import { formatCents } from './itemization'
import { OUTCOME_LABELS } from './labels'
import type { AuditResult, Cents, ClaimResult } from './types'

export interface SettlementOptions {
  landlordName?: string
  tenantName?: string
  propertyLabel?: string
  format?: (cents: Cents) => string
}

export interface SettlementProposal {
  subject: string
  body: string
}

function line(claim: ClaimResult, fmt: (c: Cents) => string): string {
  const reason = claim.reasons[0]?.text ?? ''
  return `- ${claim.description}: ${fmt(claim.claimedCents)} claimed. ${reason}`.trimEnd()
}

/**
 * A neutral settlement proposal built only from the audit result. No threats, no legal claims.
 * Pure: the same result always gives the same text.
 */
export function buildSettlementProposal(result: AuditResult, options: SettlementOptions = {}): SettlementProposal {
  const fmt = options.format ?? ((c: Cents) => formatCents(c))
  const t = result.totals
  const accepted = result.claims.filter((c) => c.outcome === 'approved' || c.outcome === 'approved_reduced')
  const disputed = result.claims.filter((c) => c.outcome === 'disputed_preexisting' || c.outcome === 'disputed_wear_and_tear')
  const pending = result.claims.filter((c) => c.outcome === 'disputed_unitemized')

  const sections: string[] = [
    options.landlordName ? `Hello ${options.landlordName},` : 'Hello,',
    '',
    `Thank you for sending the proposed deductions from my security deposit${options.propertyLabel ? ` for ${options.propertyLabel}` : ''}. I have gone through each charge against my move-in and move-out photos and the lease dates, and I would like to settle this fairly.`,
  ]

  if (accepted.length > 0) {
    sections.push('', 'Charges I am happy to accept:')
    for (const c of accepted) {
      const note = c.outcome === 'approved_reduced' ? ` (${fmt(c.allowedCents)} after allowing for the age of the item)` : ` (${fmt(c.allowedCents)})`
      sections.push(`- ${c.description}${note}`)
    }
  }
  if (disputed.length > 0) {
    sections.push('', 'Charges I ask you to reconsider, with my reasons:')
    for (const c of disputed) sections.push(`${line(c, fmt)} [${OUTCOME_LABELS[c.outcome]}]`)
  }
  if (pending.length > 0) {
    sections.push('', 'Charges I can review once I have an itemized invoice:')
    for (const c of pending) sections.push(`- ${c.description}: ${fmt(c.claimedCents)}`)
  }

  sections.push(
    '',
    t.refundDueCents >= 0
      ? `On this basis I propose that the deductions total ${fmt(t.allowedCents)} and that ${fmt(t.refundDueCents)} of the ${fmt(t.depositCents)} deposit is returned to me${pending.length > 0 ? ', subject to the invoices above' : ''}.`
      : `On this basis the accepted deductions of ${fmt(t.allowedCents)} are ${fmt(-t.refundDueCents)} more than the ${fmt(t.depositCents)} deposit.`,
    '',
    'The photos, their SHA-256 hashes and the line-by-line calculation are in the attached report, so you can check every figure. I am glad to talk it through.',
    '',
    'Thank you.',
    options.tenantName ?? '',
  )

  return {
    subject: 'Proposed settlement of security deposit',
    body: sections.join('\n').trimEnd(),
  }
}
