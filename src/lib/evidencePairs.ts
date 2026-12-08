import type { ClaimResult } from './audit'
import type { ClaimView, EvidenceView } from './repo'

/**
 * The move-in and move-out photos that support a claim, for the audit cards and the report.
 * Order of preference for the move-in photo: the claim's own link, the evidence the audit cited,
 * then the baseline the linked move-out photo was matched to. The move-out photo is the claim's
 * own link, else the one matched to the chosen move-in photo.
 */
export function pairFor(
  claim: ClaimView,
  result: Pick<ClaimResult, 'reasons'>,
  evidence: readonly EvidenceView[],
): { before?: EvidenceView; after?: EvidenceView } {
  const linkedAfter = claim.moveOutItemId ? evidence.find((e) => e.id === claim.moveOutItemId && e.phase === 'move_out') : undefined
  const baselineId =
    claim.baselineItemId ??
    result.reasons.find((r) => r.evidenceIds.length > 0)?.evidenceIds[0] ??
    linkedAfter?.baselineItemId
  const before = baselineId ? evidence.find((e) => e.id === baselineId && e.phase === 'move_in') : undefined
  const after = linkedAfter ?? (before ? evidence.find((e) => e.phase === 'move_out' && e.baselineItemId === before.id) : undefined)
  return { before, after }
}
