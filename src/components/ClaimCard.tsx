import { ChevronDown, FileQuestion, FileWarning, Pencil, Trash2 } from 'lucide-react'
import { ProvenanceBadge, StatusBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { CATEGORY_LABELS } from '@/lib/audit'
import { MISSING_TEXT, describeAssumption, describeStep, explain, type ClaimAssessment } from '@/lib/audit/v2'
import { formatMoney } from '@/lib/format'
import { pairFor } from '@/lib/evidencePairs'
import type { ClaimView, EvidenceView } from '@/lib/repo'
import { cn } from '@/lib/utils'

const STATUS_RULE: Record<ClaimAssessment['status'], string> = {
  documented: 'border-l-ink-3',
  documentation_pending: 'border-l-amber-400',
  contradicted_by_move_in_evidence: 'border-l-emerald-500',
  not_supported_by_age_assumption: 'border-l-emerald-500',
}

/**
 * One deduction: what was claimed, what the evidence supports, what is still waiting for documents, and why.
 * Missing evidence is shown here, on the claim it affects, rather than on a separate checklist.
 */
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
  result: ClaimAssessment
  evidence: EvidenceView[]
  busy: boolean
  onEdit: () => void
  onDelete: () => void
  onItemize: () => void
}) {
  const { before, after } = pairFor(claim, result, evidence)
  // Only what changes the figures is shown here; optional suggestions would turn every card amber.
  const required = result.missing.filter((m) => m.required)
  const third =
    result.pendingCents > 0
      ? { label: 'Waiting', value: result.pendingCents, tone: 'text-amber-800' }
      : { label: 'Not supported', value: result.contestedCents, tone: result.contestedCents > 0 ? 'text-emerald-700' : 'text-ink-3' }

  return (
    <article
      className={cn('min-w-0 overflow-hidden rounded-xl border border-hairline border-l-2 bg-sheet', STATUS_RULE[result.status])}
      data-testid="claim-card"
      data-status={result.status}
    >
      <div className="grid grid-cols-1 gap-3 p-3.5 sm:p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start md:gap-6">
        <div className="min-w-0">
          <p className="eyebrow">{CATEGORY_LABELS[claim.category]}</p>
          <h3 className="mt-0.5 text-[15px] leading-snug font-semibold break-words">{claim.description}</h3>
          {claim.landlordNote && <p className="mt-0.5 text-xs text-ink-3">Landlord wrote: “{claim.landlordNote}”</p>}
          <div className="mt-2"><StatusBadge assessment={result} /></div>
          <p className="mt-2 text-sm text-ink-2">{explain(result, formatMoney)}</p>
        </div>

        {/* Figures never truncate, and sit on one baseline even when a label wraps to two lines. */}
        <dl className="grid grid-cols-3 overflow-hidden rounded-lg border border-hairline bg-paper text-right md:w-[22rem]">
          <div className="flex min-w-0 flex-col px-2 py-2 sm:px-2.5">
            <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Claimed</dt>
            <dd className="figure mt-auto pt-0.5 text-[clamp(12px,3.6vw,14px)] font-medium whitespace-nowrap sm:text-sm text-ink" aria-label="Amount claimed">{formatMoney(result.claimedCents)}</dd>
          </div>
          <div className="flex min-w-0 flex-col border-l border-hairline px-2 py-2 sm:px-2.5">
            <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Supported</dt>
            <dd className="figure mt-auto pt-0.5 text-[clamp(12px,3.6vw,14px)] font-medium whitespace-nowrap sm:text-sm text-ink">{formatMoney(result.supportedCents)}</dd>
          </div>
          <div className="flex min-w-0 flex-col border-l border-hairline px-2 py-2 sm:px-2.5">
            <dt className="text-[10.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">{third.label}</dt>
            <dd className={cn('figure mt-auto pt-0.5 text-[clamp(12px,3.6vw,14px)] font-medium whitespace-nowrap sm:text-sm', third.tone)}>{formatMoney(third.value)}</dd>
          </div>
        </dl>
      </div>

      {required.length > 0 && (
        <div className="border-t border-hairline bg-amber-50/40 px-3.5 py-3 sm:px-4" data-testid="claim-missing">
          <p className="eyebrow flex items-center gap-1.5 text-amber-900"><FileWarning className="size-3.5" aria-hidden /> Missing for this charge</p>
          <ul className="mt-1 grid gap-1 text-sm text-ink-2">
            {required.map((m) => (
              <li key={m.code} className="flex gap-2">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-amber-600" aria-hidden />
                <span className="min-w-0">{MISSING_TEXT[m.code]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 border-t border-hairline px-3.5 py-3 sm:px-4 md:grid-cols-[minmax(0,1fr)_auto] md:gap-6">
        <details className="group min-w-0">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            How this was worked out <ChevronDown className="size-4 transition-transform duration-150 group-open:rotate-180" aria-hidden />
          </summary>
          <ol className="mt-2 grid gap-1 text-sm text-ink-2" data-testid="claim-steps">
            {result.steps.map((s, i) => (
              <li key={s.code + i} className="figure text-[12.5px]">{describeStep(s, formatMoney)}</li>
            ))}
          </ol>
          {result.assumptions.length > 0 && (
            <>
              <p className="eyebrow mt-3">Assumptions</p>
              <ul className="mt-1 grid gap-1 text-[13px] text-ink-3">
                {result.assumptions.map((a) => <li key={a.code}>{describeAssumption(a, formatMoney)}</li>)}
              </ul>
            </>
          )}
        </details>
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
        {result.status === 'documentation_pending' && (
          <Button type="button" size="sm" onClick={onItemize}><FileQuestion aria-hidden /> Request itemization</Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={onEdit}><Pencil aria-hidden /> Edit</Button>
        <Button type="button" size="sm" variant="ghost" className="ml-auto text-ink-3" disabled={busy} onClick={onDelete} aria-label={`Delete claim: ${claim.description}`}><Trash2 aria-hidden /> Delete</Button>
      </div>
    </article>
  )
}
