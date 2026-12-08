import type { Provenance } from '../provenance'

/** All money is an integer number of minor units (cents). */
export type Cents = number

/** Calendar date, `YYYY-MM-DD`. No time zones: the audit never reads a clock. */
export type IsoDate = string

export type ClaimCategory =
  | 'painting'
  | 'carpet'
  | 'flooring'
  | 'appliance'
  | 'blinds'
  | 'cleaning'
  | 'repair'
  | 'other'

export type Outcome =
  | 'approved' // the tenant owes the full amount claimed
  | 'approved_reduced' // the tenant owes a depreciated share of the amount claimed
  | 'disputed_preexisting' // the defect is documented in the move-in evidence
  | 'disputed_wear_and_tear' // the item had reached the end of its useful life
  | 'disputed_unitemized' // no (matching) itemized invoice for a charge at or above the threshold

export type ReasonCode =
  | 'preexisting_defect'
  | 'self_reported_baseline'
  | 'wear_and_tear_full'
  | 'wear_and_tear_partial'
  | 'missing_invoice_reference'
  | 'missing_invoice_total'
  | 'invoice_total_mismatch'
  | 'invoice_not_required'
  | 'tenant_responsible'

export interface Lease {
  startISO: IsoDate
  /** Move-out date. The tenancy length is measured from `startISO` to here. */
  endISO: IsoDate
  depositCents: Cents
}

export interface BaselineItem {
  id: string
  roomId: string
  /** Defect tags recorded at move-in, for example `countertop-burn`. Compared case-insensitively. */
  tags: readonly string[]
  note?: string
  provenance: Provenance
}

export interface Invoice {
  ref?: string
  totalCents?: Cents
}

export interface Claim {
  id: string
  description: string
  category: ClaimCategory
  amountCents: Cents
  /**
   * The defect the landlord points to. A pre-existing match needs a scope: `baselineItemId`
   * (that item only) or `roomId` (any baseline item in that room). With neither, nothing matches.
   */
  defectTag?: string
  baselineItemId?: string
  roomId?: string
  invoice?: Invoice
  /** Age of the item in months when the tenancy started. 0 (the default) means new. */
  ageAtMoveInMonths?: number
}

export interface AuditConfig {
  /** Charges at or above this need an itemized invoice that matches the amount claimed. */
  itemizationThresholdCents: Cents
  /** Useful life in months per category. A category not listed is never depreciated. */
  usefulLifeMonths: Readonly<Partial<Record<ClaimCategory, number>>>
}

export interface AuditInput {
  lease: Lease
  claims: readonly Claim[]
  baseline: readonly BaselineItem[]
  config?: AuditConfig
}

export interface Reason {
  code: ReasonCode
  text: string
  /** Baseline evidence item ids this reason relies on. */
  evidenceIds: readonly string[]
}

export type ItemizationGap = 'invoice_reference' | 'invoice_total' | 'invoice_total_mismatch'

export interface ClaimResult {
  claimId: string
  description: string
  category: ClaimCategory
  outcome: Outcome
  claimedCents: Cents
  /** What the audit says the tenant may owe for this claim. */
  allowedCents: Cents
  /** claimedCents - allowedCents */
  disputedCents: Cents
  reasons: readonly Reason[]
  /** Present only for `disputed_unitemized`. */
  itemization?: {
    missing: readonly ItemizationGap[]
    invoiceTotalCents?: Cents
  }
}

export interface AuditTotals {
  depositCents: Cents
  claimedCents: Cents
  allowedCents: Cents
  disputedCents: Cents
  /** Part of the disputed total that is waiting only on an itemized invoice. */
  pendingItemizationCents: Cents
  /** depositCents - allowedCents. Negative means the allowed deductions exceed the deposit. */
  refundDueCents: Cents
}

export interface AuditResult {
  engineVersion: string
  tenancyMonths: number
  claims: readonly ClaimResult[]
  totals: AuditTotals
}
