import type { ClaimCategory } from '../types'

/**
 * Assessment engine v2: what the evidence supports, what is still waiting for documents, and what the
 * evidence contradicts. It does not decide anything. Inputs and results are plain JSON with integers only,
 * so they can be stored, exported and re-run byte for byte (see rules.ts).
 */
export const ENGINE_VERSION = '2.0.0'
/** Identifies this exact logic. A change to how claims are assessed gets a new version; old ones stay runnable. */
export const RULES_VERSION = 'assessment-2.0.0'
export const INPUT_SCHEMA = 'cleardeposit.audit-input/2'
export const RESULT_SCHEMA = 'cleardeposit.audit-result/2'

export type Cents = number

export interface RulesConfig {
  /** Charges at or above this are expected to come with an itemized invoice whose total matches. */
  itemizationThresholdCents: Cents
  /** Assumed useful life in months, by category. Categories not listed are never age-adjusted. */
  usefulLifeMonths: Partial<Record<ClaimCategory, number>>
  /** Whether to adjust replacement charges for the item's age at all. */
  applyDepreciation: boolean
}

export type EvidenceKind =
  | 'photo' | 'agreement' | 'receipt' | 'invoice' | 'deduction_statement' | 'correspondence' | 'inspection_report' | 'other_document'

export interface AssessmentEvidence {
  id: string
  kind: EvidenceKind
  roomId: string | null
  phase: 'move_in' | 'move_out' | 'other'
  /** Defect tags written on the item, compared case-insensitively with a claim's defect tag. */
  tags: string[]
  /** 1 = live capture in the app, 2 = imported afterwards (self-reported date). */
  tier: 1 | 2
}

export interface AssessmentClaim {
  id: string
  description: string
  category: ClaimCategory
  amountCents: Cents
  defectTag: string | null
  roomId: string | null
  baselineItemId: string | null
  moveOutItemId: string | null
  invoiceRef: string | null
  invoiceTotalCents: Cents | null
  /** An uploaded invoice or receipt document for this charge. */
  invoiceItemId: string | null
  /** Age of the item in months when the tenancy began. 0 means new. */
  ageAtMoveInMonths: number
}

export interface AssessmentInput {
  schema: typeof INPUT_SCHEMA
  rulesVersion: typeof RULES_VERSION
  config: RulesConfig
  lease: {
    /** Move-in date, `YYYY-MM-DD`. Null when the tenant is disputing without a move-in record. */
    startISO: string | null
    /** Move-out date, `YYYY-MM-DD`. */
    endISO: string
    depositCents: Cents
  }
  claims: AssessmentClaim[]
  evidence: AssessmentEvidence[]
}

export type AssessmentStatus =
  /** The documents provided support this amount (possibly after an age adjustment). */
  | 'documented'
  /** Above the itemization threshold without a matching invoice: the amount waits for documents. Never zeroed. */
  | 'documentation_pending'
  /** The move-in record already shows this defect. */
  | 'contradicted_by_move_in_evidence'
  /** Under the stated useful-life assumption, the item had no value left. */
  | 'not_supported_by_age_assumption'

export type AssessmentFlag =
  | 'age_reduction_applied'
  | 'self_reported_move_in_evidence'
  | 'invoice_total_mismatch'
  | 'below_itemization_threshold'
  | 'tenancy_unknown'

export type MissingCode =
  | 'invoice_reference'
  | 'invoice_total'
  | 'invoice_matching_total'
  /** Suggested only: a copy of the invoice, uploaded as a document. Does not change the numbers. */
  | 'invoice_copy'
  /** The claim names a defect but no move-in photo or report covers that room. */
  | 'move_in_record'

export interface MissingItem {
  code: MissingCode
  /** True if its absence is why the amount is pending. */
  required: boolean
}

export interface EvidenceRef {
  id: string
  role: 'move_in_record' | 'invoice'
  /** linked_item: the tenant linked this exact item; room_tag_match: same room and same defect tag; attached: uploaded for this claim. */
  basis: 'linked_item' | 'room_tag_match' | 'attached'
  tier: 1 | 2
}

export type AssumptionCode = 'useful_life' | 'no_useful_life' | 'tenancy_unknown' | 'depreciation_off' | 'itemization_threshold'
export interface Assumption {
  code: AssumptionCode
  values: Record<string, number | string>
}

export type StepCode = 'claimed' | 'contradicted' | 'age_adjusted' | 'fully_depreciated' | 'pending' | 'supported'
export interface Step {
  code: StepCode
  values: Record<string, number | string>
  resultCents: Cents
}

export interface ClaimAssessment {
  claimId: string
  description: string
  category: ClaimCategory
  status: AssessmentStatus
  flags: AssessmentFlag[]
  claimedCents: Cents
  /** What the documents and stated assumptions support. */
  supportedCents: Cents
  /** What would be supported once the missing documents arrive. */
  pendingCents: Cents
  /** claimed - supported - pending: what the evidence or assumptions do not support. */
  contestedCents: Cents
  evidence: EvidenceRef[]
  missing: MissingItem[]
  assumptions: Assumption[]
  steps: Step[]
}

export interface AssessmentTotals {
  depositCents: Cents
  claimedCents: Cents
  supportedCents: Cents
  pendingCents: Cents
  contestedCents: Cents
  /** If every pending charge is later documented and kept. The lower end of the range. */
  refundIfPendingAllowedCents: Cents
  /** If only charges documented today are kept. The upper end of the range. */
  refundIfOnlyDocumentedCents: Cents
}

export interface AssessmentResult {
  schema: typeof RESULT_SCHEMA
  rulesVersion: typeof RULES_VERSION
  engineVersion: typeof ENGINE_VERSION
  /** Null when the move-in date is unknown. */
  tenancyMonths: number | null
  claims: ClaimAssessment[]
  totals: AssessmentTotals
}
