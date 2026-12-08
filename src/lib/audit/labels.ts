import type { ClaimCategory, Outcome } from './types'

/** Semantic tone for badges: emerald = claim stands, amber = needs attention, rose = claim rejected. */
export type Tone = 'emerald' | 'amber' | 'rose'

export const OUTCOME_LABELS: Readonly<Record<Outcome, string>> = {
  approved: 'Approved',
  approved_reduced: 'Approved (Reduced)',
  disputed_preexisting: 'Disputed: Pre-Existing Defect',
  disputed_wear_and_tear: 'Disputed: Normal Wear & Tear',
  disputed_unitemized: 'Disputed: Missing Itemized Invoice',
}

export const OUTCOME_TONES: Readonly<Record<Outcome, Tone>> = {
  approved: 'emerald',
  approved_reduced: 'amber',
  disputed_preexisting: 'rose',
  disputed_wear_and_tear: 'rose',
  disputed_unitemized: 'amber',
}

export const CATEGORY_LABELS: Readonly<Record<ClaimCategory, string>> = {
  painting: 'Painting',
  carpet: 'Carpet',
  flooring: 'Flooring',
  appliance: 'Appliance',
  blinds: 'Blinds / curtains',
  cleaning: 'Cleaning',
  repair: 'Repair',
  other: 'Other',
}