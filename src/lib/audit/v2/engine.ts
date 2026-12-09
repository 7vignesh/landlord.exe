/**
 * Deterministic deposit assessment, v2. Pure: no clock, randomness, network or I/O. Money is integer cents.
 *
 * Per claim, in this order (recorded in `steps`):
 *  1. Move-in record: the claim's defect tag is on a move-in item in scope        -> contradicted_by_move_in_evidence
 *  2. Age: depreciate by the stated useful life; nothing left                      -> not_supported_by_age_assumption
 *  3. Documentation: at or above the threshold without a matching invoice         -> documentation_pending (amount kept as pending)
 *  4. Otherwise                                                                     -> documented (possibly age-adjusted)
 *
 * Differences from v1: a missing invoice never turns a charge into zero; it becomes pending, and totals give a
 * refund RANGE. Unknown move-in dates skip the age step instead of guessing. Every number has a step and
 * every rule a stated assumption. This is arithmetic over supplied evidence, not legal advice.
 */
import { AuditInputError, isBefore, parseIsoDate, wholeMonthsBetween } from '../dates'
import { depreciatedCents } from '../engine'
import {
  ENGINE_VERSION,
  INPUT_SCHEMA,
  RESULT_SCHEMA,
  RULES_VERSION,
  type AssessmentClaim,
  type AssessmentEvidence,
  type AssessmentFlag,
  type AssessmentInput,
  type AssessmentResult,
  type AssessmentTotals,
  type Assumption,
  type ClaimAssessment,
  type EvidenceRef,
  type MissingItem,
  type RulesConfig,
  type Step,
} from './types'

const CATEGORIES = ['painting', 'carpet', 'flooring', 'appliance', 'blinds', 'cleaning', 'repair', 'other'] as const
const KINDS = ['photo', 'agreement', 'receipt', 'invoice', 'deduction_statement', 'correspondence', 'inspection_report', 'other_document'] as const
/**
 * Largest amount accepted for any single figure: 10,000,000,000.00 in the currency's main unit. With at most
 * MAX_CLAIMS claims, every sum stays far below Number.MAX_SAFE_INTEGER, so integer cents stay exact.
 */
export const MAX_CENTS = 1_000_000_000_000
export const MAX_CLAIMS = 1000
const MAX_LIFE_MONTHS = 1200

export function runAssessment(input: AssessmentInput): AssessmentResult {
  validate(input)
  const tenancyMonths = input.lease.startISO ? wholeMonthsBetween(input.lease.startISO, input.lease.endISO) : null
  const claims = input.claims.map((c) => assess(c, input, tenancyMonths))
  return {
    schema: RESULT_SCHEMA,
    rulesVersion: RULES_VERSION,
    engineVersion: ENGINE_VERSION,
    tenancyMonths,
    claims,
    totals: totals(input.lease.depositCents, claims),
  }
}

const norm = (t: string) => t.trim().toLowerCase()

/** Move-in items the claim's defect tag could be checked against, and how they were chosen. */
function moveInScope(claim: AssessmentClaim, evidence: readonly AssessmentEvidence[]) {
  const moveIn = evidence.filter((e) => e.phase === 'move_in' && (e.kind === 'photo' || e.kind === 'inspection_report'))
  if (claim.baselineItemId !== null) return { basis: 'linked_item' as const, items: moveIn.filter((e) => e.id === claim.baselineItemId) }
  if (claim.roomId !== null) return { basis: 'room_tag_match' as const, items: moveIn.filter((e) => e.roomId === claim.roomId) }
  return { basis: 'room_tag_match' as const, items: [] }
}

function assess(claim: AssessmentClaim, input: AssessmentInput, tenancyMonths: number | null): ClaimAssessment {
  const config = input.config
  const flags: AssessmentFlag[] = []
  const evidence: EvidenceRef[] = []
  const missing: MissingItem[] = []
  const assumptions: Assumption[] = []
  const steps: Step[] = [{ code: 'claimed', values: {}, resultCents: claim.amountCents }]
  const base = { claimId: claim.id, description: claim.description, category: claim.category, claimedCents: claim.amountCents }
  const done = (status: ClaimAssessment['status'], supportedCents: number, pendingCents: number): ClaimAssessment => ({
    ...base,
    status,
    flags,
    supportedCents,
    pendingCents,
    contestedCents: claim.amountCents - supportedCents - pendingCents,
    evidence,
    missing,
    assumptions,
    steps,
  })

  if (claim.invoiceItemId !== null) {
    const doc = input.evidence.find((e) => e.id === claim.invoiceItemId)
    if (doc) evidence.push({ id: doc.id, role: 'invoice', basis: 'attached', tier: doc.tier })
  }

  // 1. Move-in record ---------------------------------------------------------------------------------
  const tag = claim.defectTag ? norm(claim.defectTag) : ''
  if (tag) {
    const scope = moveInScope(claim, input.evidence)
    const matches = scope.items.filter((e) => e.tags.some((t) => norm(t) === tag))
    if (matches.length > 0) {
      for (const m of matches) evidence.push({ id: m.id, role: 'move_in_record', basis: scope.basis, tier: m.tier })
      if (matches.every((m) => m.tier === 2)) flags.push('self_reported_move_in_evidence')
      steps.push({ code: 'contradicted', values: { defectTag: tag, items: matches.length }, resultCents: 0 })
      return done('contradicted_by_move_in_evidence', 0, 0)
    }
    if (scope.items.length === 0) missing.push({ code: 'move_in_record', required: false })
  }

  // 2. Age ------------------------------------------------------------------------------------------
  let value = claim.amountCents
  const life = config.usefulLifeMonths[claim.category]
  if (life !== undefined) {
    if (!config.applyDepreciation) {
      assumptions.push({ code: 'depreciation_off', values: {} })
    } else if (tenancyMonths === null) {
      flags.push('tenancy_unknown')
      assumptions.push({ code: 'tenancy_unknown', values: {} })
    } else {
      const age = claim.ageAtMoveInMonths + tenancyMonths
      value = depreciatedCents(claim.amountCents, life, age)
      assumptions.push({ code: 'useful_life', values: { category: claim.category, lifeMonths: life, ageMonths: age, ageAtMoveInMonths: claim.ageAtMoveInMonths, tenancyMonths } })
      if (value === 0) {
        steps.push({ code: 'fully_depreciated', values: { lifeMonths: life, ageMonths: age }, resultCents: 0 })
        return done('not_supported_by_age_assumption', 0, 0)
      }
      if (value < claim.amountCents) {
        flags.push('age_reduction_applied')
        steps.push({ code: 'age_adjusted', values: { amountCents: claim.amountCents, lifeMonths: life, ageMonths: age, remainingMonths: life - age }, resultCents: value })
      }
    }
  } else {
    assumptions.push({ code: 'no_useful_life', values: { category: claim.category } })
  }

  // 3. Documentation ----------------------------------------------------------------------------------
  assumptions.push({ code: 'itemization_threshold', values: { thresholdCents: config.itemizationThresholdCents } })
  if (claim.amountCents >= config.itemizationThresholdCents) {
    const ref = claim.invoiceRef?.trim()
    if (!ref) missing.push({ code: 'invoice_reference', required: true })
    if (claim.invoiceTotalCents === null) missing.push({ code: 'invoice_total', required: true })
    else if (claim.invoiceTotalCents !== claim.amountCents) {
      missing.push({ code: 'invoice_matching_total', required: true })
      flags.push('invoice_total_mismatch')
    }
    if (claim.invoiceItemId === null) missing.push({ code: 'invoice_copy', required: false })
    if (missing.some((m) => m.required)) {
      steps.push({ code: 'pending', values: {}, resultCents: value })
      return done('documentation_pending', 0, value)
    }
  } else {
    flags.push('below_itemization_threshold')
  }

  // 4. Documented ---------------------------------------------------------------------------------------
  steps.push({ code: 'supported', values: {}, resultCents: value })
  return done('documented', value, 0)
}

function totals(depositCents: number, claims: readonly ClaimAssessment[]): AssessmentTotals {
  let claimed = 0
  let supported = 0
  let pending = 0
  for (const c of claims) {
    claimed += c.claimedCents
    supported += c.supportedCents
    pending += c.pendingCents
  }
  return {
    depositCents,
    claimedCents: claimed,
    supportedCents: supported,
    pendingCents: pending,
    contestedCents: claimed - supported - pending,
    refundIfPendingAllowedCents: depositCents - supported - pending,
    refundIfOnlyDocumentedCents: depositCents - supported,
  }
}

// ---- Validation ---------------------------------------------------------------------------------------

function cents(v: unknown, what: string, min: number): void {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > MAX_CENTS) throw new AuditInputError(`${what} must be a whole number of cents between ${min} and ${MAX_CENTS}.`)
}
function text(v: unknown, what: string, max: number, nullable = false): void {
  if (nullable && v === null) return
  if (typeof v !== 'string' || v.length > max) throw new AuditInputError(`${what} must be text of at most ${max} characters.`)
}

export function validate(input: AssessmentInput): void {
  if (input.schema !== INPUT_SCHEMA) throw new AuditInputError(`Unsupported input schema ${String(input.schema)}.`)
  if (input.rulesVersion !== RULES_VERSION) throw new AuditInputError(`This engine runs ${RULES_VERSION}, not ${String(input.rulesVersion)}.`)
  const c: RulesConfig = input.config
  cents(c.itemizationThresholdCents, 'config.itemizationThresholdCents', 0)
  if (typeof c.applyDepreciation !== 'boolean') throw new AuditInputError('config.applyDepreciation must be true or false.')
  for (const [category, life] of Object.entries(c.usefulLifeMonths)) {
    if (!(CATEGORIES as readonly string[]).includes(category)) throw new AuditInputError(`Unknown category ${category}.`)
    if (!Number.isSafeInteger(life) || (life as number) < 1 || (life as number) > MAX_LIFE_MONTHS) throw new AuditInputError(`config.usefulLifeMonths.${category} must be a whole number of months between 1 and ${MAX_LIFE_MONTHS}.`)
  }
  cents(input.lease.depositCents, 'lease.depositCents', 0)
  // Real calendar dates only (2025-99-99 is refused), whether or not a move-in date is known.
  parseIsoDate(input.lease.endISO)
  if (input.lease.startISO !== null) {
    parseIsoDate(input.lease.startISO)
    if (isBefore(input.lease.endISO, input.lease.startISO)) throw new AuditInputError('The move-out date is before the move-in date.')
  }
  const ids = new Set<string>()
  for (const e of input.evidence) {
    text(e.id, 'evidence id', 100)
    if (ids.has(e.id)) throw new AuditInputError(`Duplicate evidence id "${e.id}".`)
    ids.add(e.id)
    if (!(KINDS as readonly string[]).includes(e.kind)) throw new AuditInputError(`Unknown evidence kind ${e.kind}.`)
    if (e.tier !== 1 && e.tier !== 2) throw new AuditInputError('Evidence tier must be 1 or 2.')
  }
  if (input.claims.length > MAX_CLAIMS) throw new AuditInputError(`A calculation takes at most ${MAX_CLAIMS} charges.`)
  const claimIds = new Set<string>()
  for (const k of input.claims) {
    text(k.id, 'claim id', 100)
    if (claimIds.has(k.id)) throw new AuditInputError(`Duplicate claim id "${k.id}".`)
    claimIds.add(k.id)
    text(k.description, `claim ${k.id} description`, 500)
    if (!(CATEGORIES as readonly string[]).includes(k.category)) throw new AuditInputError(`claim ${k.id} has an unknown category.`)
    cents(k.amountCents, `claim ${k.id} amountCents`, 1)
    if (k.invoiceTotalCents !== null) cents(k.invoiceTotalCents, `claim ${k.id} invoiceTotalCents`, 0)
    if (!Number.isSafeInteger(k.ageAtMoveInMonths) || k.ageAtMoveInMonths < 0 || k.ageAtMoveInMonths > 12000) throw new AuditInputError(`claim ${k.id} ageAtMoveInMonths must be a whole number of at least 0.`)
    text(k.defectTag, `claim ${k.id} defectTag`, 100, true)
    text(k.invoiceRef, `claim ${k.id} invoiceRef`, 200, true)
    for (const ref of [k.roomId, k.baselineItemId, k.moveOutItemId, k.invoiceItemId]) text(ref, `claim ${k.id} reference`, 100, true)
  }
}
