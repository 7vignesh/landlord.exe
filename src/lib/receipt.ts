import type { AssessmentTotals } from './audit/v2'
import { formatMoney } from './format'

/** Formats the refund (a single figure, or the range when charges are still waiting for documents). */
export function refundText(t: AssessmentTotals): string {
  return t.pendingCents > 0 ? `${formatMoney(t.refundIfPendingAllowedCents)} – ${formatMoney(t.refundIfOnlyDocumentedCents)}` : formatMoney(t.refundIfOnlyDocumentedCents)
}

/** True when either end of the refund is negative: the charges in that scenario exceed the deposit. */
export function refundHasNegative(t: AssessmentTotals): boolean {
  return t.refundIfPendingAllowedCents < 0 || t.refundIfOnlyDocumentedCents < 0
}
