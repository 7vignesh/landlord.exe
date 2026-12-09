import { FileQuestion, Pencil, Trash2 } from 'lucide-react'
import { OutcomeBadge, ProvenanceBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { CATEGORY_LABELS, type ClaimResult } from '@/lib/audit'
import { formatMoney } from '@/lib/format'
import { pairFor } from '@/lib/evidencePairs'
import type { ClaimView, EvidenceView } from '@/lib/repo'
import { cn } from '@/lib/utils'

const OUTCOME_RULE: Record<ClaimResult['outcome'], string> = {
  approved: 'border-l-emerald-500',
  approved_reduced: 'border-l-amber-400',
  disputed_preexisting: 'border-l-rose-500',
  disputed_wear_and_tear: 'border-l-rose-500',
  disputed_unitemized: 'border-l-amber-400',
}

/** One deduction as an audit row: the claim, claimed vs approved figures, the assessment, the reasoning and the evidence. */
export function ClaimCard({
  claim,
  result,
  evidence,
  busy,
  onEdit,
  onDelete,
  onItemize,
}: {
  claim: ClaimView
  result: ClaimResult
  evidence: EvidenceView[]
  busy: boolean
  onEdit: () => void
  onDelete: () => void
  onItemize: () => void
}) {
  const { before, after } = pairFor(claim, result, evidence)
  const reasons = result.reasons.filter((r) => r.code !== 'invoice_not_required')
  return (
    <article
      className={cn('min-w-0 overflow-hidden rounded-xl border border-hairline border-l-2 bg-sheet', OUTCOME_RULE[result.outcome])}
      data-testid="claim-card"
      data-outcome={result.outcome}
    >
      <div className="grid grid-cols-1 gap-3 p-3.5 sm:p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start md:gap-6">
        <div className="min-w-0">
          <p className="eyebrow">{CATEGORY_LABELS[claim.category]}</p>
          <h3 className="mt-0.5 text-[15px] leading-snug font-semibold break-words">{claim.description}</h3>
          {claim.landlordNote && <p className="mt-0.5 text-xs text-ink-3">Landlord: “{claim.landlordNote}”</p>}
          <div className="mt-2"><OutcomeBadge outcome={result.outcome} /></div>
        </div>

        <dl className="grid grid-cols-3 overflow-hidden rounded-lg border border-hairline bg-paper text-right md:w-[22rem]">
          <div className="min-w-0 px-2.5 py-2">
            <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Claimed</dt>
            <dd className="figure mt-0.5 truncate text-sm font-medium text-ink" aria-label="Amount claimed">{formatMoney(result.claimedCents)}</dd>
          </div>
          <div className="min-w-0 border-l border-hairline px-2.5 py-2">
            <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Approved</dt>
            <dd className="figure mt-0.5 truncate text-sm font-medium text-ink">{formatMoney(result.allowedCents)}</dd>
          </div>
          <div className="min-w-0 border-l border-hairline px-2.5 py-2">
            <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Disputed</dt>
            <dd className={cn('figure mt-0.5 truncate text-sm font-medium', result.disputedCents > 0 ? 'text-emerald-700' : 'text-ink-3')}>{formatMoney(result.disputedCents)}</dd>
          </div>
        </dl>
      </div>

      <div className="grid grid-cols-1 gap-3 border-t border-hairline px-3.5 py-3 sm:px-4 md:grid-cols-[minmax(0,1fr)_auto] md:gap-6">
        <div className="min-w-0">
          <p className="eyebrow">Audit reasoning</p>
          <ul className="mt-1 grid gap-1 text-sm text-ink-2">
            {reasons.map((r) => (
              <li key={r.code + r.text} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-3" aria-hidden />
                <span className="min-w-0">{r.text}</span>
              </li>
            ))}
          </ul>
        </div>
        {(before || after) && (
          <div className="grid grid-cols-2 gap-2 md:w-[22rem]">
            {[{ item: before, label: 'Move-in' }, { item: after, label: 'Move-out' }].map(({ item, label }) =>
              item ? (
                <figure key={label} className="min-w-0">
                  {item.imageUrl && <img src={item.imageUrl} alt={`${label}: ${item.note}`} className="aspect-[4/3] w-full rounded-md border border-hairline object-cover" loading="lazy" />}
                  <figcaption className="mt-1 grid gap-1">
                    <span className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{label}</span>
                    <ProvenanceBadge item={item} className="text-[11px]" />
                  </figcaption>
                </figure>
              ) : (
                <div key={label} className="grid place-items-center rounded-md border border-dashed border-hairline text-[11px] text-ink-3">No {label.toLowerCase()} photo</div>
              ),
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-hairline bg-paper/60 px-3.5 py-2.5 sm:px-4">
        {result.outcome === 'disputed_unitemized' && (
          <Button type="button" size="sm" onClick={onItemize}><FileQuestion aria-hidden /> Request Itemization</Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={onEdit}><Pencil aria-hidden /> Edit</Button>
        <Button type="button" size="sm" variant="ghost" className="ml-auto text-ink-3" disabled={busy} onClick={onDelete} aria-label={`Delete claim: ${claim.description}`}><Trash2 aria-hidden /> Delete</Button>
      </div>
    </article>
  )
}
