import type { ReactNode } from 'react'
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
    // dt and dd sit directly in the grouping div, as a description list requires; the note is a second dd.
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-2.5">
      <dt className={cn('min-w-0 text-sm', strong ? 'font-semibold text-ink' : 'text-ink-2')}>{label}</dt>
      <dd className={cn('figure shrink-0 text-right text-[15px] font-medium', tone ?? 'text-ink')} data-testid={testId}>{value}</dd>
      {note && <dd className="col-span-2 mt-0.5 text-xs text-ink-3">{note}</dd>}
    </div>
  )
}
