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
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <dt className={cn('min-w-0 text-sm', strong ? 'font-semibold text-ink' : 'text-ink-2')}>{label}</dt>
        <dd className={cn('figure shrink-0 text-right text-[15px] font-medium', tone ?? 'text-ink')} data-testid={testId}>{value}</dd>
      </div>
      {note && <p className="mt-0.5 text-xs text-ink-3">{note}</p>}
    </div>
  )
}
