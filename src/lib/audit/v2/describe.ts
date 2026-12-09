/**
 * Plain-language text for assessment results. Kept apart from the engine so stored results stay free of
 * wording and currency formatting; changing a sentence here never changes a reproducible result.
 */
import { CATEGORY_LABELS } from '../labels'
import type { Tone } from '../labels'
import type { AssessmentStatus, Assumption, ClaimAssessment, MissingCode, Step } from './types'

export type Money = (cents: number) => string

export const STATUS_LABELS: Readonly<Record<AssessmentStatus, string>> = {
  documented: 'Supported by what was provided',
  documentation_pending: 'Waiting for an itemized invoice',
  contradicted_by_move_in_evidence: 'Move-in record shows this already',
  not_supported_by_age_assumption: 'Past its assumed useful life',
}

/** emerald: the evidence is on the tenant's side; amber: open; zinc-like slate: the charge is supported. */
export const STATUS_TONES: Readonly<Record<AssessmentStatus, Tone | 'slate'>> = {
  documented: 'slate',
  documentation_pending: 'amber',
  contradicted_by_move_in_evidence: 'emerald',
  not_supported_by_age_assumption: 'emerald',
}

export function statusLabel(a: Pick<ClaimAssessment, 'status' | 'flags'>): string {
  if (a.status === 'documented' && a.flags.includes('age_reduction_applied')) return 'Supported after an age adjustment'
  return STATUS_LABELS[a.status]
}

const category = (c: string) => (CATEGORY_LABELS as Record<string, string>)[c]?.toLowerCase() ?? c

export function describeAssumption(a: Assumption, money: Money): string {
  const v = a.values
  switch (a.code) {
    case 'useful_life':
      return `A ${category(String(v.category))} item is assumed to last ${v.lifeMonths} months. It was ${v.ageMonths} months old at move-out (${v.ageAtMoveInMonths} at move-in plus ${v.tenancyMonths} months of tenancy).`
    case 'no_useful_life':
      return `${CATEGORY_LABELS[v.category as keyof typeof CATEGORY_LABELS] ?? v.category} charges are not adjusted for age.`
    case 'tenancy_unknown':
      return 'The move-in date is not known, so no age adjustment was applied. Adding it may lower this charge.'
    case 'depreciation_off':
      return 'Age adjustments are switched off for this assessment.'
    case 'itemization_threshold':
      return `Charges of ${money(Number(v.thresholdCents))} or more are expected to come with an itemized invoice whose total matches the charge.`
  }
}

export function describeStep(s: Step, money: Money): string {
  const v = s.values
  switch (s.code) {
    case 'claimed':
      return `Claimed: ${money(s.resultCents)}`
    case 'contradicted':
      return `The move-in record already shows "${v.defectTag}", so none of this charge is supported: ${money(0)}`
    case 'age_adjusted':
      return `Age adjustment: ${money(Number(v.amountCents))} × ${v.remainingMonths} of ${v.lifeMonths} months of life left = ${money(s.resultCents)} (rounded to the nearest unit)`
    case 'fully_depreciated':
      return `Age adjustment: ${v.ageMonths} months old against a ${v.lifeMonths}-month life leaves ${money(0)}`
    case 'pending':
      return `Waiting for documents: ${money(s.resultCents)} would be supported once a matching itemized invoice is provided`
    case 'supported':
      return `Supported: ${money(s.resultCents)}`
  }
}

export const MISSING_TEXT: Readonly<Record<MissingCode, string>> = {
  invoice_reference: 'The invoice or receipt number for this charge',
  invoice_total: 'The invoice total for this charge',
  invoice_matching_total: 'An invoice whose total matches the amount charged, or an explanation of the difference',
  invoice_copy: 'A copy of the invoice, uploaded as a document',
  move_in_record: 'A move-in photo of this room',
}

/** One sentence that says why the claim got its status, for cards and the report. */
export function explain(a: ClaimAssessment, money: Money): string {
  switch (a.status) {
    case 'contradicted_by_move_in_evidence':
      return a.flags.includes('self_reported_move_in_evidence')
        ? 'Your move-in photos already show this. They were imported later, so their dates are self-reported.'
        : 'Your move-in photos already show this.'
    case 'not_supported_by_age_assumption':
      return 'Under the stated useful-life assumption, the item had no value left when you moved out.'
    case 'documentation_pending':
      return a.flags.includes('invoice_total_mismatch')
        ? `The invoice total does not match the charge. ${money(a.pendingCents)} waits until the difference is explained.`
        : `No itemized invoice yet. ${money(a.pendingCents)} waits for one; it is not counted as owed or as refunded.`
    case 'documented':
      return a.flags.includes('age_reduction_applied')
        ? `Supported, reduced to ${money(a.supportedCents)} for the item's age.`
        : a.flags.includes('below_itemization_threshold')
          ? 'Counted as supported under the fixed preset: charges below the invoice threshold are not expected to have an invoice. This is arithmetic, not a finding that the charge is fair.'
          : 'Supported by the invoice details provided.'
  }
}
