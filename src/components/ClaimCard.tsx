import { FileQuestion, Pencil, Trash2 } from 'lucide-react'
import { OutcomeBadge, ProvenanceBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { CATEGORY_LABELS, type ClaimResult } from '@/lib/audit'
import { formatMoney } from '@/lib/format'
import { pairFor } from '@/lib/evidencePairs'
import type { ClaimView, EvidenceView } from '@/lib/repo'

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
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4" data-testid="claim-card" data-outcome={result.outcome}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 sm:text-base">{claim.description}</h3>
          <p className="text-xs text-slate-600">{CATEGORY_LABELS[claim.category]}{claim.landlordNote ? ` · “${claim.landlordNote}”` : ''}</p>
        </div>
        <p className="tabular text-base font-semibold text-slate-900 sm:text-lg" aria-label="Amount claimed">{formatMoney(result.claimedCents)}</p>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <OutcomeBadge outcome={result.outcome} />
        <span className="tabular text-xs text-slate-700">
          You owe <strong>{formatMoney(result.allowedCents)}</strong> · disputed <strong>{formatMoney(result.disputedCents)}</strong>
        </span>
      </div>

      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
        {result.reasons.filter((r) => r.code !== 'invoice_not_required').map((r) => <li key={r.code + r.text}>{r.text}</li>)}
      </ul>

      {(before || after) && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {[{ item: before, label: 'Move-in' }, { item: after, label: 'Move-out' }].map(({ item, label }) =>
            item ? (
              <figure key={label} className="min-w-0">
                {item.imageUrl && <img src={item.imageUrl} alt={`${label}: ${item.note}`} className="aspect-[4/3] w-full rounded-lg border border-slate-200 object-cover" loading="lazy" />}
                <figcaption className="mt-1 grid gap-1 text-xs text-slate-700">
                  <span className="font-medium">{label}</span>
                  <ProvenanceBadge item={item} className="max-w-full text-[11px]" />
                </figcaption>
              </figure>
            ) : null,
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {result.outcome === 'disputed_unitemized' && (
          <Button type="button" size="sm" onClick={onItemize}><FileQuestion aria-hidden /> Request Itemization</Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={onEdit}><Pencil aria-hidden /> Edit</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onDelete} aria-label={`Delete claim: ${claim.description}`}><Trash2 aria-hidden /> Delete</Button>
      </div>
    </article>
  )
}
