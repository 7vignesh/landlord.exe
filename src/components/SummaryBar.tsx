import { cn } from '@/lib/utils'
import type { AuditTotals } from '@/lib/audit'
import { formatMoney } from '@/lib/format'

function Cell({ label, value, tone, testId, first }: { label: string; value: string; tone?: 'emerald' | 'rose' | 'ink'; testId: string; first?: boolean }) {
  return (
    <div className={cn('min-w-0 px-2 py-2.5 sm:px-4 sm:py-3', !first && 'border-l border-hairline')}>
      <dt className="text-[10.5px] leading-tight font-semibold tracking-[0.04em] text-ink-3 uppercase sm:text-[11px]">{label}</dt>
      <dd
        className={cn(
          // Never truncate money: the size scales with the viewport so the full figure always fits a quarter of a phone screen.
          'figure mt-1 text-[clamp(11px,3.2vw,13px)] font-medium tracking-[-0.03em] whitespace-nowrap sm:text-xl sm:tracking-[-0.02em] lg:text-2xl',
          tone === 'emerald' ? 'text-emerald-700' : tone === 'rose' ? 'text-rose-700' : 'text-ink',
        )}
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  )
}

/** The sticky four-column ledger strip. Recomputed from the audit result whenever a claim or an evidence link changes. */
export function SummaryBar({ totals }: { totals: AuditTotals }) {
  const negative = totals.refundDueCents < 0
  return (
    <div className="sticky top-0 z-20 -mx-4 bg-paper/95 px-4 pt-2 pb-2 backdrop-blur-sm sm:mx-0 sm:px-0 print:static">
      <dl className="grid grid-cols-4 overflow-hidden rounded-xl border border-hairline bg-sheet" aria-label="Deposit summary" data-testid="summary-bar">
        <Cell first label="Deposit Held" value={formatMoney(totals.depositCents)} testId="stat-deposit" />
        <Cell label="Claimed Deductions" value={formatMoney(totals.claimedCents)} testId="stat-claimed" />
        <Cell label="Disputed & Saved" value={formatMoney(totals.disputedCents)} tone="emerald" testId="stat-disputed" />
        <Cell label="Net Refundable" value={formatMoney(totals.refundDueCents)} tone={negative ? 'rose' : 'ink'} testId="stat-refund" />
      </dl>
      {(totals.pendingItemizationCents > 0 || negative) && (
        <p className="mt-1.5 px-1 text-xs text-ink-3">
          {totals.pendingItemizationCents > 0 && (
            <>
              <span className="figure text-amber-800">{formatMoney(totals.pendingItemizationCents)}</span> of the disputed amount is waiting on itemized invoices.{' '}
            </>
          )}
          {negative && 'Approved deductions exceed the deposit.'}
        </p>
      )}
    </div>
  )
}
