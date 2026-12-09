import { cn } from '@/lib/utils'
import type { AssessmentTotals } from '@/lib/audit/v2'
import { formatMoney } from '@/lib/format'

function Cell({ label, value, tone, testId, first }: { label: string; value: string; tone?: 'emerald' | 'amber' | 'ink'; testId: string; first?: boolean }) {
  return (
    <div className={cn('min-w-0 px-2 py-2.5 sm:px-4 sm:py-3', !first && 'border-l border-hairline')}>
      <dt className="text-[10.5px] leading-tight font-semibold tracking-[0.04em] text-ink-3 uppercase sm:text-[11px]">{label}</dt>
      <dd
        className={cn(
          // Never truncate money: the size scales with the viewport so the full figure always fits a third of a phone screen.
          'figure mt-1 text-[clamp(12px,3.6vw,14px)] font-medium tracking-[-0.03em] whitespace-nowrap sm:text-xl sm:tracking-[-0.02em] lg:text-2xl',
          tone === 'emerald' ? 'text-emerald-700' : tone === 'amber' ? 'text-amber-800' : 'text-ink',
        )}
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  )
}

/**
 * The sticky ledger strip. The refund is a range: the lower end assumes every charge still waiting for an
 * invoice is documented and kept; the upper end counts only what is documented today.
 */
export function SummaryBar({ totals }: { totals: AssessmentTotals }) {
  const low = totals.refundIfPendingAllowedCents
  const high = totals.refundIfOnlyDocumentedCents
  const ranged = totals.pendingCents > 0
  return (
    <div className="sticky top-0 z-20 -mx-4 bg-paper/95 px-4 pt-2 pb-2 backdrop-blur-sm sm:mx-0 sm:px-0 print:static">
      <div className="overflow-hidden rounded-xl border border-hairline bg-sheet" data-testid="summary-bar">
        <dl className="grid grid-cols-3" aria-label="Deposit summary">
          <Cell first label="Deposit held" value={formatMoney(totals.depositCents)} testId="stat-deposit" />
          <Cell label="Claimed" value={formatMoney(totals.claimedCents)} testId="stat-claimed" />
          <Cell label="Supported now" value={formatMoney(totals.supportedCents)} testId="stat-supported" />
        </dl>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-hairline bg-paper px-3 py-2 sm:px-4" aria-live="polite">
          <p className="text-xs font-semibold text-ink-2 sm:text-sm">{ranged ? 'Refund range' : 'Refund'}</p>
          <p className="figure text-sm font-medium text-ink sm:text-lg" data-testid="stat-refund">
            {ranged ? (
              <>
                <span data-testid="stat-refund-low">{formatMoney(low)}</span> <span className="text-ink-3">to</span> <span data-testid="stat-refund-high">{formatMoney(high)}</span>
              </>
            ) : (
              <span data-testid="stat-refund-high">{formatMoney(high)}</span>
            )}
          </p>
          {ranged && (
            <p className="w-full text-xs text-ink-3">
              <span className="figure text-amber-800">{formatMoney(totals.pendingCents)}</span> is waiting for itemized invoices. The lower figure assumes all of it is documented and kept; the higher figure counts only what is documented now.
            </p>
          )}
          {(low < 0 || high < 0) && <p className="w-full text-xs text-rose-700" data-testid="negative-note">A negative figure means the charges in this scenario add up to more than the deposit. It is arithmetic over the entries here, not an amount anyone is legally owed.</p>}
        </div>
      </div>
    </div>
  )
}
