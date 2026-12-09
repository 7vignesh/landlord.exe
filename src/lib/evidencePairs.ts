import type { ClaimAssessment } from './audit/v2'
import type { ClaimView, EvidenceView } from './repo'

/**
 * The move-in and move-out photos that belong with a claim, for the claim cards and the report.
 * Move-in photo, in order of preference: the claim's own link, the move-in record the assessment cited,
 * then the baseline the linked move-out photo was matched to. Move-out photo: the claim's own link, else
 * the one matched to the chosen move-in photo.
 */
export function pairFor(
  claim: ClaimView,
  result: Pick<ClaimAssessment, 'evidence'>,
  evidence: readonly EvidenceView[],
): { before?: EvidenceView; after?: EvidenceView } {
  const linkedAfter = claim.moveOutItemId ? evidence.find((e) => e.id === claim.moveOutItemId && e.phase === 'move_out') : undefined
  const baselineId = claim.baselineItemId ?? result.evidence.find((r) => r.role === 'move_in_record')?.id ?? linkedAfter?.baselineItemId
  const before = baselineId ? evidence.find((e) => e.id === baselineId && e.phase === 'move_in') : undefined
  const after = linkedAfter ?? (before ? evidence.find((e) => e.phase === 'move_out' && e.baselineItemId === before.id) : undefined)
  return { before, after }
}
