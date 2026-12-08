import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { AuditTotals } from '@/lib/audit'
import { formatMoney } from '@/lib/format'

function Stat({ label, value, note, tone, testId }: { label: string; value: string; note?: ReactNode; tone?: 'emerald' | 'rose'; testId: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <dt className="text-xs font-medium text-slate-600">{label}</dt>
      <dd className={cn('tabular mt-1 text-xl font-semibold text-slate-900 sm:text-2xl', tone === 'emerald' && 'text-emerald-800', tone === 'rose' && 'text-rose-700')} data-testid={testId}>
        {value}
      </dd>
      {note && <p className="mt-0.5 text-xs text-slate-600">{note}</p>}
    </div>
  )
}

/** The four running totals. Recomputed from the audit result whenever a claim or an evidence link changes. */
export function SummaryBar({ totals }: { totals: AuditTotals }) {
  const negative = totals.refundDueCents < 0
  return (
    <dl className="grid grid-cols-1 grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" aria-label="Deposit summary" data-testid="summary-bar">
      <Stat label="Total Deposit" value={formatMoney(totals.depositCents)} testId="stat-deposit" />
      <Stat label="Landlord Claimed Deductions" value={formatMoney(totals.claimedCents)} testId="stat-claimed" />
      <Stat
        label="Disputed Amount Saved"
        value={formatMoney(totals.disputedCents)}
        tone="emerald"
        testId="stat-disputed"
        note={totals.pendingItemizationCents > 0 ? `${formatMoney(totals.pendingItemizationCents)} of it is waiting on itemized invoices` : undefined}
      />
      <Stat
        label="Net Refundable Balance"
        value={formatMoney(totals.refundDueCents)}
        tone={negative ? 'rose' : 'emerald'}
        testId="stat-refund"
        note={negative ? 'Approved deductions exceed the deposit' : undefined}
      />
    </dl>
  )
}
