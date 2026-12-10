import { cn } from '@/lib/utils'
import type { AssessmentTotals } from '@/lib/audit/v2'
import { formatMoney } from '@/lib/format'

function Cell({ label, value, testId, first }: { label: string; value: string; testId: string; first?: boolean }) {
  return (
    <div className={cn('min-w-0 px-2 py-2.5 sm:px-4 sm:py-3', !first && 'border-l border-dashed border-hairline')}>
      <dt className="text-[10.5px] leading-tight font-semibold tracking-[0.04em] text-ink-3 uppercase sm:text-[11px]">{label}</dt>
      <dd
        // Never truncate money: the size scales with the viewport so the full figure always fits a third of a phone screen.
        className="figure mt-1 text-[clamp(12px,3.6vw,14px)] font-medium tracking-[-0.03em] whitespace-nowrap text-ink sm:text-lg sm:tracking-[-0.02em]"
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  )
}

/**
 * The deposit summary as a receipt: the refund first, then the figures it comes from.
 * Presentation only. Every amount is read from the engine's `AssessmentTotals`; nothing is added, subtracted or rounded here.
 * The refund is a range: the lower end assumes every charge still waiting for an invoice is documented and kept;
 * the upper end counts only what is documented today.
 */
export function SummaryBar({ totals }: { totals: AssessmentTotals }) {
  const low = totals.refundIfPendingAllowedCents
  const high = totals.refundIfOnlyDocumentedCents
  const ranged = totals.pendingCents > 0
  return (
    // Not sticky: the site header is already sticky, and a pinned receipt would sit under it and cover the claims.
    <div className="pt-2">
      <div className="receipt overflow-hidden" data-testid="summary-bar">
        <div className="px-4 pt-4 pb-3 sm:px-5" aria-live="polite">
          <p className="eyebrow">{ranged ? 'Estimated refund range' : 'Estimated refund'}</p>
          <p className="figure mt-1 text-[1.5rem] leading-tight font-medium tracking-[-0.03em] text-ink sm:text-[1.9rem]" data-testid="stat-refund">
            {ranged ? (
              <>
                {/* Each figure stays whole; on narrow screens the range breaks before "to", never inside a figure. */}
                <span className="whitespace-nowrap" data-testid="stat-refund-low">{formatMoney(low)}</span>{' '}
                <span className="whitespace-nowrap"><span className="text-[0.6em] text-ink-3">to</span> <span data-testid="stat-refund-high">{formatMoney(high)}</span></span>
              </>
            ) : (
              <span data-testid="stat-refund-high">{formatMoney(high)}</span>
            )}
          </p>
          {ranged && (
            <p className="mt-1.5 max-w-2xl text-xs text-ink-3">
              <span className="figure text-amber-800">{formatMoney(totals.pendingCents)}</span> is waiting for itemized invoices. The lower figure assumes all of it is documented and kept; the higher figure counts only what is documented now.
            </p>
          )}
          {(low < 0 || high < 0) && <p className="mt-1.5 text-xs text-rose-700" data-testid="negative-note">A negative figure means the charges in this scenario add up to more than the deposit. It is arithmetic over the entries here, not an amount anyone is legally owed.</p>}
        </div>
        <dl className="receipt-rule grid grid-cols-3" aria-label="Deposit summary">
          <Cell first label="Deposit held" value={formatMoney(totals.depositCents)} testId="stat-deposit" />
          <Cell label="Claimed" value={formatMoney(totals.claimedCents)} testId="stat-claimed" />
          <Cell label="Supported now" value={formatMoney(totals.supportedCents)} testId="stat-supported" />
        </dl>
        <p className="border-t border-dashed border-hairline px-4 py-2 text-[11px] text-ink-3 sm:px-5">An estimate from the entries and evidence here, by fixed published rules. Not legal advice; deposit rules vary by jurisdiction.</p>
      </div>
    </div>
  )
}
