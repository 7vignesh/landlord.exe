import { labelFor, isRetroactive } from '../provenance'
import { DEFAULT_AUDIT_CONFIG } from './config'
import { AuditInputError, isBefore, wholeMonthsBetween } from './dates'
import type {
  AuditConfig,
  AuditInput,
  AuditResult,
  AuditTotals,
  BaselineItem,
  Cents,
  Claim,
  ClaimResult,
  ItemizationGap,
  Outcome,
  Reason,
} from './types'

export const ENGINE_VERSION = '1.0.0'

/**
 * Deterministic deposit audit. Pure: no clock, randomness, network or I/O. Money is integer cents.
 *
 * Per claim, in this order:
 *  1. Pre-existing: the claim's defect tag is on a move-in item in scope   -> disputed_preexisting, $0
 *  2. Wear and tear: depreciate by useful life; nothing left              -> disputed_wear_and_tear, $0
 *  3. Itemization: charge >= threshold without a matching invoice         -> disputed_unitemized, $0 until resolved
 *  4. Otherwise: partly depreciated -> approved_reduced, else approved
 *
 * This is arithmetic over evidence the tenant supplied. It is not legal advice.
 */
export function runAudit(input: AuditInput): AuditResult {
  const config = input.config ?? DEFAULT_AUDIT_CONFIG
  validateInput(input, config)

  const tenancyMonths = wholeMonthsBetween(input.lease.startISO, input.lease.endISO)
  const claims = input.claims.map((claim) => auditClaim(claim, input.baseline, tenancyMonths, config))

  return {
    engineVersion: ENGINE_VERSION,
    tenancyMonths,
    claims,
    totals: computeTotals(input.lease.depositCents, claims),
  }
}

/** Value of `costCents` after depreciating over `lifeMonths`, rounded half up to the cent. */
export function depreciatedCents(costCents: Cents, lifeMonths: number, ageMonths: number): Cents {
  const remaining = Math.max(0, lifeMonths - ageMonths)
  // floor((2 * cost * remaining + life) / (2 * life)) is round-half-up. BigInt keeps it exact at any size a Number can hold.
  return Number((2n * BigInt(costCents) * BigInt(remaining) + BigInt(lifeMonths)) / (2n * BigInt(lifeMonths)))
}

function auditClaim(
  claim: Claim,
  baseline: readonly BaselineItem[],
  tenancyMonths: number,
  config: AuditConfig,
): ClaimResult {
  const reasons: Reason[] = []
  const base = { claimId: claim.id, description: claim.description, category: claim.category, claimedCents: claim.amountCents }

  // 1. Pre-existing defect documented at move-in
  const matches = findPreexisting(claim, baseline)
  if (matches.length > 0) {
    const ids = matches.map((m) => m.id)
    reasons.push({
      code: 'preexisting_defect',
      text: `The move-in evidence already records "${claim.defectTag?.trim()}" (${ids.join(', ')}).`,
      evidenceIds: ids,
    })
    const retro = matches.filter((m) => isRetroactive(m.provenance))
    if (retro.length === matches.length) {
      reasons.push({
        code: 'self_reported_baseline',
        text: `This move-in evidence is labelled "${labelFor(retro[0].provenance)}": its date is self-reported, not independently timestamped.`,
        evidenceIds: ids,
      })
    }
    return { ...base, outcome: 'disputed_preexisting', allowedCents: 0, disputedCents: claim.amountCents, reasons }
  }

  // 2. Wear and tear
  const life = config.usefulLifeMonths[claim.category]
  let allowedByWear = claim.amountCents
  if (life !== undefined) {
    const age = (claim.ageAtMoveInMonths ?? 0) + tenancyMonths
    allowedByWear = depreciatedCents(claim.amountCents, life, age)
    if (allowedByWear === 0) {
      reasons.push({
        code: 'wear_and_tear_full',
        text: `Normal wear and tear: a ${claim.category} item has a useful life of ${life} months and was ${age} months old at move-out.`,
        evidenceIds: [],
      })
      return { ...base, outcome: 'disputed_wear_and_tear', allowedCents: 0, disputedCents: claim.amountCents, reasons }
    }
    if (allowedByWear < claim.amountCents) {
      reasons.push({
        code: 'wear_and_tear_partial',
        text: `Depreciated: a ${claim.category} item has a useful life of ${life} months and was ${age} months old at move-out, so ${life - age} of ${life} months of value remained.`,
        evidenceIds: [],
      })
    }
  }

  // 3. Itemization
  if (claim.amountCents >= config.itemizationThresholdCents) {
    const missing = invoiceGaps(claim)
    if (missing.length > 0) {
      for (const gap of missing) reasons.push(gapReason(gap, claim))
      return {
        ...base,
        outcome: 'disputed_unitemized',
        allowedCents: 0,
        disputedCents: claim.amountCents,
        reasons,
        itemization: {
          missing,
          ...(claim.invoice?.totalCents !== undefined ? { invoiceTotalCents: claim.invoice.totalCents } : {}),
        },
      }
    }
  } else {
    reasons.push({
      code: 'invoice_not_required',
      text: `Below the itemization threshold of ${config.itemizationThresholdCents} cents, so no invoice is required.`,
      evidenceIds: [],
    })
  }

  // 4. Tenant responsible, fully or for a depreciated share
  const outcome: Outcome = allowedByWear < claim.amountCents ? 'approved_reduced' : 'approved'
  reasons.push({
    code: 'tenant_responsible',
    text:
      outcome === 'approved'
        ? 'No pre-existing record, no depreciation, and the charge is supported.'
        : 'No pre-existing record and the charge is supported; only the depreciated share is allowed.',
    evidenceIds: [],
  })
  return { ...base, outcome, allowedCents: allowedByWear, disputedCents: claim.amountCents - allowedByWear, reasons }
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase()
}

function findPreexisting(claim: Claim, baseline: readonly BaselineItem[]): BaselineItem[] {
  const tag = claim.defectTag ? normalizeTag(claim.defectTag) : ''
  if (tag === '') return []
  let scope: readonly BaselineItem[]
  if (claim.baselineItemId !== undefined) scope = baseline.filter((b) => b.id === claim.baselineItemId)
  else if (claim.roomId !== undefined) scope = baseline.filter((b) => b.roomId === claim.roomId)
  else return []
  return scope.filter((b) => b.tags.some((t) => normalizeTag(t) === tag))
}

function invoiceGaps(claim: Claim): ItemizationGap[] {
  const gaps: ItemizationGap[] = []
  const ref = claim.invoice?.ref?.trim()
  const total = claim.invoice?.totalCents
  if (!ref) gaps.push('invoice_reference')
  if (total === undefined) gaps.push('invoice_total')
  else if (total !== claim.amountCents) gaps.push('invoice_total_mismatch')
  return gaps
}

function gapReason(gap: ItemizationGap, claim: Claim): Reason {
  switch (gap) {
    case 'invoice_reference':
      return { code: 'missing_invoice_reference', text: 'No invoice or receipt reference was provided.', evidenceIds: [] }
    case 'invoice_total':
      return { code: 'missing_invoice_total', text: 'No invoice total was provided.', evidenceIds: [] }
    case 'invoice_total_mismatch':
      return {
        code: 'invoice_total_mismatch',
        text: `The invoice total (${claim.invoice?.totalCents} cents) does not match the amount claimed (${claim.amountCents} cents).`,
        evidenceIds: [],
      }
  }
}

function computeTotals(depositCents: Cents, claims: readonly ClaimResult[]): AuditTotals {
  let claimed = 0
  let allowed = 0
  let pending = 0
  for (const c of claims) {
    claimed += c.claimedCents
    allowed += c.allowedCents
    if (c.outcome === 'disputed_unitemized') pending += c.claimedCents
  }
  return {
    depositCents,
    claimedCents: claimed,
    allowedCents: allowed,
    disputedCents: claimed - allowed,
    pendingItemizationCents: pending,
    refundDueCents: depositCents - allowed,
  }
}

function assertCents(value: number, label: string, min: number): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new AuditInputError(`${label} must be an integer number of cents >= ${min}, got ${value}`)
  }
}

function validateInput(input: AuditInput, config: AuditConfig): void {
  assertCents(input.lease.depositCents, 'lease.depositCents', 0)
  if (isBefore(input.lease.endISO, input.lease.startISO)) {
    throw new AuditInputError('lease.endISO is before lease.startISO')
  }
  assertCents(config.itemizationThresholdCents, 'config.itemizationThresholdCents', 0)
  for (const [category, life] of Object.entries(config.usefulLifeMonths)) {
    if (life === undefined) continue
    if (!Number.isSafeInteger(life) || life < 1) {
      throw new AuditInputError(`config.usefulLifeMonths.${category} must be a whole number of months >= 1`)
    }
  }
  const seen = new Set<string>()
  for (const claim of input.claims) {
    if (seen.has(claim.id)) throw new AuditInputError(`Duplicate claim id "${claim.id}"`)
    seen.add(claim.id)
    assertCents(claim.amountCents, `claim ${claim.id} amountCents`, 1)
    if (claim.invoice?.totalCents !== undefined) assertCents(claim.invoice.totalCents, `claim ${claim.id} invoice.totalCents`, 0)
    const age = claim.ageAtMoveInMonths ?? 0
    if (!Number.isSafeInteger(age) || age < 0) {
      throw new AuditInputError(`claim ${claim.id} ageAtMoveInMonths must be a whole number >= 0`)
    }
  }
}
