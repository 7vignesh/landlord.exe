import { BrandMark } from '@/components/BrandMark'
import { OutcomeBadge, ProvenanceBadge } from '@/components/badges'
import { ProofLines } from '@/components/ProofLines'
import { buildSettlementProposal, CATEGORY_LABELS, type AuditResult } from '@/lib/audit'
import { APP_NAME } from '@/lib/brand'
import { pairFor } from '@/lib/evidencePairs'
import { formatDate, formatMoney, formatUtc } from '@/lib/format'
import { proofId } from '@/lib/proof'
import { isRetroactive } from '@/lib/provenance'
import type { EvidenceView, WorkspaceView } from '@/lib/repo'
import { cn } from '@/lib/utils'

function PhotoProof({ item, label }: { item?: EvidenceView; label: string }) {
  if (!item) {
    return (
      <div className="grid min-h-28 place-items-center rounded-lg border border-dashed border-hairline p-3 text-center text-xs text-ink-3">
        No {label.toLowerCase()} photo linked
      </div>
    )
  }
  return (
    <figure className="print-avoid-break min-w-0 overflow-hidden rounded-lg border border-hairline">
      <div className="relative bg-obsidian">
        {item.imageUrl ? (
          <img src={item.imageUrl} alt={`${label}: ${item.note || 'photo'}`} className="aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="grid aspect-[4/3] w-full place-items-center bg-zinc-100 text-xs text-ink-3">Photo not on this device</div>
        )}
        <span className="absolute top-2 left-2 rounded bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-paper uppercase">{label}</span>
      </div>
      <figcaption className="grid gap-2 border-t border-hairline bg-paper p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="figure text-[11px] font-medium text-ink">{proofId(item)}</span>
          <span className="figure text-[11px] text-ink-3">{formatUtc(item.capturedAtUtc)}</span>
        </div>
        <ProvenanceBadge item={item} className="text-[11px]" />
        <ProofLines item={item} />
      </figcaption>
    </figure>
  )
}

function Row({ label, value, testId, strong, tone }: { label: string; value: string; testId?: string; strong?: boolean; tone?: string }) {
  return (
    <tr className={cn(strong && 'border-t-2 border-ink')}>
      <th scope="row" className={cn('py-2 pr-4 text-left', strong ? 'font-semibold text-ink' : 'font-medium text-ink-2')}>{label}</th>
      <td className={cn('figure py-2 text-right whitespace-nowrap', strong ? 'text-base font-medium' : 'text-sm', tone ?? 'text-ink')} data-testid={testId}>{value}</td>
    </tr>
  )
}

/** The settlement packet as an A4 folio. Screen-only controls live outside this component. */
export function ReportView({ ws, result, generatedAtUtc }: { ws: WorkspaceView; result: AuditResult; generatedAtUtc: string }) {
  const t = result.totals
  const proposal = buildSettlementProposal(result, { propertyLabel: ws.name, format: formatMoney })
  const photos = ws.evidence
  const tier1 = photos.filter((e) => !isRetroactive(e.provenance))
  const tier2 = photos.filter((e) => isRetroactive(e.provenance))
  const approved = result.claims.filter((c) => c.allowedCents > 0)
  const refundLabel = t.refundDueCents >= 0 ? 'Refund due to tenant' : 'Balance beyond the deposit'

  return (
    <article
      className="mx-auto w-full max-w-3xl border border-hairline bg-sheet px-5 py-6 text-ink sm:px-12 sm:py-12 print:max-w-none print:border-0 print:p-0"
      data-testid="report"
    >
      <header className="border-b-2 border-ink pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-8" />
            <div>
              <p className="text-sm font-bold tracking-[-0.02em]">{APP_NAME}</p>
              <p className="eyebrow">Security deposit settlement packet</p>
            </div>
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-right text-[11px]">
            <dt className="text-ink-3">Prepared</dt>
            <dd className="figure text-ink-2">{formatUtc(generatedAtUtc)}</dd>
            <dt className="text-ink-3">Engine</dt>
            <dd className="figure text-ink-2">v{result.engineVersion} · fixed rules</dd>
          </dl>
        </div>
        <h2 className="mt-6 text-2xl leading-tight font-bold tracking-[-0.025em] sm:text-[28px]">{ws.name}</h2>
        <p className="mt-1 text-sm text-ink-3">{ws.addressLabel}</p>
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="border-l border-hairline pl-3">
            <dt className="eyebrow">Tenancy</dt>
            <dd className="figure mt-0.5 text-sm">{formatDate(ws.lease.startISO)} → {formatDate(ws.lease.endISO)}</dd>
          </div>
          <div className="border-l border-hairline pl-3">
            <dt className="eyebrow">Duration</dt>
            <dd className="figure mt-0.5 text-sm">{result.tenancyMonths} months</dd>
          </div>
          <div className="border-l border-hairline pl-3">
            <dt className="eyebrow">Evidence</dt>
            <dd className="figure mt-0.5 text-sm">{photos.length} photos · {tier1.length} T1 · {tier2.length} T2</dd>
          </div>
        </dl>
      </header>

      <section aria-labelledby="r-summary" className="print-avoid-break mt-8">
        <h3 id="r-summary" className="eyebrow">1 · Summary</h3>
        <table className="mt-2 w-full">
          <tbody className="divide-y divide-hairline">
            <Row label="Security deposit held" value={formatMoney(t.depositCents)} testId="r-deposit" />
            <Row label="Deductions claimed by landlord" value={formatMoney(t.claimedCents)} testId="r-claimed" />
            <Row label="Deductions supported by the evidence" value={formatMoney(t.allowedCents)} testId="r-allowed" />
            <Row
              label={`Disputed${t.pendingItemizationCents > 0 ? ` (incl. ${formatMoney(t.pendingItemizationCents)} awaiting itemized invoices)` : ''}`}
              value={formatMoney(t.disputedCents)}
              testId="r-disputed"
            />
            <Row strong label={refundLabel} value={formatMoney(Math.abs(t.refundDueCents))} testId="r-refund" tone="text-emerald-700" />
          </tbody>
        </table>
      </section>

      <section aria-labelledby="r-evidence" className="print-avoid-break mt-8">
        <h3 id="r-evidence" className="eyebrow">2 · How the photos are proven</h3>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          Every photo has a SHA-256 fingerprint computed in the browser; change one pixel and the fingerprint changes. Of {photos.length} photos, {tier1.length} {tier1.length === 1 ? 'is a live capture' : 'are live captures'} (Tier 1: timestamped by an RFC 3161 time authority, or linked into a hash chain where marked) and {tier2.length} {tier2.length === 1 ? 'is a retroactive import' : 'are retroactive imports'} (Tier 2: dated by the photo&apos;s own EXIF metadata or by the tenant, so self-reported and not independently timestamped).
        </p>
      </section>

      <section aria-labelledby="r-claims" className="mt-8">
        <h3 id="r-claims" className="eyebrow">3 · Line-by-line verdicts</h3>
        <ol className="mt-3 grid grid-cols-1 gap-4">
          {result.claims.map((r, i) => {
            const claim = ws.claims.find((c) => c.id === r.claimId)
            const { before, after } = claim ? pairFor(claim, r, ws.evidence) : {}
            return (
              <li key={r.claimId} className="print-avoid-break rounded-lg border border-hairline p-3.5 sm:p-4" data-testid="report-claim">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="figure text-[11px] text-ink-3">{String(i + 1).padStart(2, '0')} · {CATEGORY_LABELS[r.category]}</p>
                    <h4 className="text-[15px] font-semibold break-words">{r.description}</h4>
                  </div>
                  <span className="figure text-sm font-medium whitespace-nowrap">{formatMoney(r.claimedCents)} claimed</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <OutcomeBadge outcome={r.outcome} />
                  <span className="text-xs text-ink-3">
                    Supported <span className="figure text-ink">{formatMoney(r.allowedCents)}</span> · Disputed <span className="figure text-ink">{formatMoney(r.disputedCents)}</span>
                  </span>
                </div>
                <ul className="mt-2 grid gap-0.5 text-sm text-ink-2">
                  {r.reasons.filter((x) => x.code !== 'invoice_not_required').map((x) => (
                    <li key={x.code + x.text} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-ink-3" aria-hidden /><span className="min-w-0">{x.text}</span></li>
                  ))}
                </ul>
                {(before || after) && (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <PhotoProof item={before} label="Move-in" />
                    <PhotoProof item={after} label="Move-out" />
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      <section aria-labelledby="r-final" className="print-avoid-break mt-8">
        <h3 id="r-final" className="eyebrow">4 · Itemized refund calculation</h3>
        <table className="mt-2 w-full">
          <tbody className="divide-y divide-hairline">
            <Row label="Security deposit" value={formatMoney(t.depositCents)} />
            {approved.map((c) => (
              <Row key={c.claimId} label={`Less: ${c.description}${c.outcome === 'approved_reduced' ? ' (after depreciation)' : ''}`} value={`−${formatMoney(c.allowedCents)}`} tone="text-ink-2" />
            ))}
            {approved.length === 0 && <Row label="Less: supported deductions" value={formatMoney(0)} />}
            <Row strong label={t.refundDueCents >= 0 ? 'Refund due' : 'Balance beyond the deposit'} value={formatMoney(Math.abs(t.refundDueCents))} testId="r-final-refund" tone="text-emerald-700" />
          </tbody>
        </table>
        {t.pendingItemizationCents > 0 && (
          <p className="mt-2 text-xs text-ink-3">If itemized invoices arrive for the {formatMoney(t.pendingItemizationCents)} still awaiting them, those charges will be reviewed and this figure may change.</p>
        )}
      </section>

      <section aria-labelledby="r-message" className="print-avoid-break mt-8">
        <h3 id="r-message" className="eyebrow">5 · Proposed message to the landlord</h3>
        <pre className="mt-2 rounded-lg border border-hairline bg-paper p-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink-2" data-testid="report-message">{proposal.body}</pre>
      </section>

      <footer className="mt-10 grid grid-cols-1 gap-6 border-t border-hairline pt-5 text-xs text-ink-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <p>{ws.disclaimer} This report is arithmetic over the evidence the tenant supplied. It is not legal advice, and deposit rules vary by jurisdiction.</p>
        <div className="self-end">
          <div className="h-8 border-b border-ink-3" />
          <p className="mt-1">Tenant signature &amp; date</p>
        </div>
      </footer>
    </article>
  )
}
