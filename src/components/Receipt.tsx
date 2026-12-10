import type { ReactNode } from 'react'
import type { AssessmentTotals } from '@/lib/audit/v2'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * The money summary as a receipt slip. Presentation only: every figure comes from the engine's `AssessmentTotals`;
 * nothing is added, subtracted or rounded here.
 */
export function Receipt({ className, children, label }: { className?: string; children: ReactNode; label: string }) {
  return (
    <figure className={cn('receipt min-w-0', className)} aria-label={label}>
      {children}
    </figure>
  )
}

export function ReceiptLine({ label, value, tone, note, testId, strong = false }: { label: ReactNode; value: ReactNode; tone?: string; note?: ReactNode; testId?: string; strong?: boolean }) {
  return (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <dt className={cn('min-w-0 text-sm', strong ? 'font-semibold text-ink' : 'text-ink-2')}>{label}</dt>
        <dd className={cn('figure shrink-0 text-right text-[15px] font-medium', tone ?? 'text-ink')} data-testid={testId}>{value}</dd>
      </div>
      {note && <p className="mt-0.5 text-xs text-ink-3">{note}</p>}
    </div>
  )
}

/** Formats the refund (a single figure, or the range when charges are still waiting for documents). */
export function refundText(t: AssessmentTotals): string {
  return t.pendingCents > 0 ? `${formatMoney(t.refundIfPendingAllowedCents)} – ${formatMoney(t.refundIfOnlyDocumentedCents)}` : formatMoney(t.refundIfOnlyDocumentedCents)
}

/** True when either end of the refund is negative: the charges in that scenario exceed the deposit. */
export function refundHasNegative(t: AssessmentTotals): boolean {
  return t.refundIfPendingAllowedCents < 0 || t.refundIfOnlyDocumentedCents < 0
}
