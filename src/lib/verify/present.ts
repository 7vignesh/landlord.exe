/**
 * Presentation of a VerificationResult for people. Pure: no clock, no network. The verification result itself
 * (schema cleardeposit.verification/1) is not changed; this only decides how its facts are worded.
 *
 * Rule: a time from the demonstration authority is a "demonstration token time". Its key is public, so it is never
 * worded as a time by which anything existed. Only a verified token from a production root may say "existed by".
 */
import { formatUtc } from '../format'
import { LIVE_TSA_DISPLAY_LABELS, PROVENANCE_LABELS, PROVENANCE_VALUES, type Provenance } from '../provenance'
import type { Check, ItemResult, VerificationResult } from './verifyBundle'

export function provenanceOfLabel(label: string): Provenance | undefined {
  return PROVENANCE_VALUES.find((p) => PROVENANCE_LABELS[p] === label)
}

/** True when anything in the result rests on the public demonstration authority. */
export function isDemonstration(r: VerificationResult): boolean {
  return (r.anchor.status === 'pass' && r.anchor.kind === 'demonstration') || r.items.some((i) => i.timeEvidence === 'rfc3161_demonstration')
}

/** The provenance label to show for an item, adjusted when its RFC 3161 token is not independent, verified evidence. */
export function itemTierText(i: ItemResult): string {
  if (provenanceOfLabel(i.tierLabel) !== 'live_tsa') return i.tierLabel
  switch (i.timeEvidence) {
    case 'rfc3161_verified':
      return i.tierLabel
    case 'rfc3161_demonstration':
      return LIVE_TSA_DISPLAY_LABELS.demonstration
    case 'rfc3161_invalid':
      return LIVE_TSA_DISPLAY_LABELS.invalid
    default:
      return LIVE_TSA_DISPLAY_LABELS.unverified
  }
}

/** What the item's token time means, or undefined when it has none worth stating. */
export function itemTimeText(i: ItemResult): string | undefined {
  if (!i.existedByUtc) return undefined
  if (i.timeEvidence === 'rfc3161_verified') return `existed by ${formatUtc(i.existedByUtc)} (independent timestamp)`
  if (i.timeEvidence === 'rfc3161_demonstration') return `demonstration token time ${formatUtc(i.existedByUtc)} (simulated)`
  return undefined
}

/** One sentence about the manifest's own timestamp. */
export function manifestTimeText(r: VerificationResult): string {
  const a = r.anchor
  if (a.status === 'pass' && a.existedByUtc && a.kind === 'demonstration')
    return `The manifest carries a demonstration token time of ${formatUtc(a.existedByUtc)}. The demonstration key is public, so this time is simulated and shows nothing about when the bundle was made.`
  if (a.status === 'pass' && a.existedByUtc) return `The manifest existed by ${formatUtc(a.existedByUtc)}, according to an independent timestamp${a.authority ? ` from ${a.authority}` : ''}.`
  if (a.status === 'fail') return 'The manifest timestamp is invalid.'
  if (a.code === 'anchor_missing') return 'The manifest has no timestamp, so it is not anchored to an outside time.'
  if (a.status === 'indeterminate' || a.status === 'unsupported') return 'The manifest has a timestamp that this page could not verify.'
  return 'The manifest has no timestamp that this page can check, so it is not anchored to an outside time.'
}

/** The text for one row of "All checks". Demonstration passes are reworded; everything else is shown as recorded. */
export function checkText(c: Check, r: VerificationResult): string {
  if (c.status !== 'pass') return c.message
  if (c.id === 'anchor' && r.anchor.kind === 'demonstration' && r.anchor.existedByUtc)
    return `The manifest token from the demonstration authority checks out. Demonstration token time ${formatUtc(r.anchor.existedByUtc)} (simulated).`
  if (c.id === 'timestamp' && c.path) {
    const item = r.items.find((i) => i.path === c.path)
    if (item?.timeEvidence === 'rfc3161_demonstration' && item.existedByUtc)
      return `${c.path}: the demonstration token checks out. Demonstration token time ${formatUtc(item.existedByUtc)} (simulated).`
  }
  return c.message
}

export type Tone = 'emerald' | 'amber' | 'rose' | 'slate'

/** Question 1, files only. Never answered with a timestamp status. */
export function integrityAnswer(r: VerificationResult): { tone: Tone; heading: string; body: string } {
  switch (r.integrity) {
    case 'failed':
      return { tone: 'rose', heading: 'Changed or damaged', body: 'Something in the bundle does not match the fingerprints recorded when it was made. Details below.' }
    case 'indeterminate':
      return { tone: 'slate', heading: 'Could not be checked', body: 'The bundle uses a format or feature this verifier does not accept. That is not proof of tampering. Details below.' }
    case 'verified_anchored':
      return { tone: 'emerald', heading: 'Files match the supplied fingerprints', body: 'Every file matches its SHA-256 fingerprint in the manifest. The manifest is independently timestamped, so files and list cannot have been replaced together since then.' }
    default:
      return {
        tone: 'emerald',
        heading: 'Files match the supplied fingerprints',
        body: 'Every file matches its SHA-256 fingerprint in the manifest. A matching manifest does not prove authenticity: without an independent timestamp, the files and the manifest could have been replaced together.',
      }
  }
}

/** Question 2: independent, demonstration, unanchored, invalid or unverifiable. */
export function timeAnswer(r: VerificationResult): { tone: Tone; heading: string; body: string } {
  const count = (k: ItemResult['timeEvidence']) => r.items.filter((i) => i.timeEvidence === k).length
  const verified = count('rfc3161_verified')
  const demo = count('rfc3161_demonstration')
  const invalid = count('rfc3161_invalid')
  const unverifiable = count('rfc3161_unverifiable')
  const anchorProd = r.anchor.status === 'pass' && r.anchor.kind !== 'demonstration'
  const anchorDemo = r.anchor.status === 'pass' && r.anchor.kind === 'demonstration'
  const parts = [
    verified && `${verified} independently timestamped`,
    demo && `${demo} with demonstration tokens (simulated times)`,
    unverifiable && `${unverifiable} with tokens that could not be verified`,
    invalid && `${invalid} with invalid tokens`,
    count('hash_chain_only') && `${count('hash_chain_only')} in the tenant's hash chain only`,
    count('self_reported') && `${count('self_reported')} with self-reported dates`,
  ].filter(Boolean)
  const items = `${r.items.length} items: ${parts.join(', ') || 'no time evidence'}.`
  const caveat = verified || anchorProd ? ' An independent timestamp shows a file existed by that time, not when or where a photo was taken.' : ''
  const body = `${manifestTimeText(r)} ${items}${caveat}`
  if (invalid || r.anchor.status === 'fail') return { tone: 'rose', heading: 'Some timestamps are invalid', body }
  if (verified) return { tone: 'emerald', heading: `${verified} of ${r.items.length} items independently timestamped`, body }
  if (anchorProd) return { tone: 'emerald', heading: 'Manifest independently timestamped', body }
  if (demo || anchorDemo) return { tone: 'amber', heading: 'Demonstration timestamps only', body }
  // A bundle with no anchor at all has nothing to verify: that is 'none', not 'could not be verified'.
  const anchorUnverifiable = (r.anchor.status === 'indeterminate' || r.anchor.status === 'unsupported') && r.anchor.code !== 'anchor_missing'
  if (unverifiable || anchorUnverifiable) return { tone: 'amber', heading: 'Timestamps could not be verified', body }
  return { tone: 'slate', heading: 'No independent timestamps', body }
}

/** The overall headline above the three answers. Keeps the established wording for each integrity outcome. */
export const OVERALL: Record<VerificationResult['integrity'], { tone: Tone; title: string }> = {
  verified_anchored: { tone: 'emerald', title: 'Intact and anchored' },
  verified_demonstration: { tone: 'amber', title: 'Demonstration only — not independently timestamped' },
  verified_unanchored: { tone: 'amber', title: 'Intact, but not anchored' },
  failed: { tone: 'rose', title: 'Changed or damaged' },
  indeterminate: { tone: 'slate', title: 'Could not be checked' },
}
