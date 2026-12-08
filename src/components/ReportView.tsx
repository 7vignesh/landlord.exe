import { OutcomeBadge, ProvenanceBadge } from '@/components/badges'
import { proofId, ProofLines } from '@/components/ProofLines'
import { buildSettlementProposal, CATEGORY_LABELS, type AuditResult } from '@/lib/audit'
import { pairFor } from '@/lib/evidencePairs'
import { formatDate, formatMoney, formatUtc } from '@/lib/format'
import { isRetroactive } from '@/lib/provenance'
import type { EvidenceView, WorkspaceView } from '@/lib/repo'

function PhotoProof({ item, label }: { item?: EvidenceView; label: string }) {
  if (!item) {
    return (
      <div className="grid place-items-center rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-600">
        No {label.toLowerCase()} photo linked
      </div>
    )
  }
  return (
    <figure className="print-avoid-break min-w-0">
      {item.imageUrl ? (
        <img src={item.imageUrl} alt={`${label}: ${item.note || 'photo'}`} className="aspect-[4/3] w-full rounded-lg border border-slate-200 object-cover" />
      ) : (
        <div className="grid aspect-[4/3] w-full place-items-center rounded-lg bg-slate-100 text-xs text-slate-600">Photo not on this device</div>
      )}
      <figcaption className="mt-1.5 grid gap-1.5">
        <span className="text-xs font-semibold text-slate-900">{label} · {formatUtc(item.capturedAtUtc)} · {proofId(item)}</span>
        <ProvenanceBadge item={item} className="w-fit text-[11px]" />
        <ProofLines item={item} />
      </figcaption>
    </figure>
  )
}

/** The settlement packet. White, linear and print-friendly; screen-only controls live outside this component. */
export function ReportView({ ws, result, generatedAtUtc }: { ws: WorkspaceView; result: AuditResult; generatedAtUtc: string }) {
  const t = result.totals
  const proposal = buildSettlementProposal(result, { propertyLabel: ws.name, format: formatMoney })
  const photos = ws.evidence
  const tier1 = photos.filter((e) => !isRetroactive(e.provenance))
  const tier2 = photos.filter((e) => isRetroactive(e.provenance))
  const approved = result.claims.filter((c) => c.allowedCents > 0)

  return (
    <article className="mx-auto w-full max-w-3xl rounded-xl border border-slate-200 bg-white p-4 text-slate-900 sm:p-8 print:max-w-none print:rounded-none print:border-0 print:p-0" data-testid="report">
      <header className="border-b border-slate-200 pb-4">
        <p className="text-xs font-medium tracking-wide text-emerald-800 uppercase">Security deposit settlement packet</p>
        <h1 className="mt-1 text-xl font-bold sm:text-2xl">{ws.name}</h1>
        <p className="text-sm text-slate-700">{ws.addressLabel}</p>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline font-medium">Tenancy </dt><dd className="inline">{formatDate(ws.lease.startISO)} to {formatDate(ws.lease.endISO)} ({result.tenancyMonths} months)</dd></div>
          <div><dt className="inline font-medium">Prepared </dt><dd className="inline">{formatUtc(generatedAtUtc)}</dd></div>
          <div><dt className="inline font-medium">Audit engine </dt><dd className="inline">v{result.engineVersion}, fixed rules</dd></div>
        </dl>
      </header>

      <section aria-labelledby="r-summary" className="print-avoid-break mt-5">
        <h2 id="r-summary" className="text-base font-semibold">Summary</h2>
        <table className="tabular mt-2 w-full text-sm">
          <tbody className="divide-y divide-slate-200">
            <tr><th scope="row" className="py-1.5 text-left font-normal">Security deposit held</th><td className="py-1.5 text-right" data-testid="r-deposit">{formatMoney(t.depositCents)}</td></tr>
            <tr><th scope="row" className="py-1.5 text-left font-normal">Deductions claimed by landlord</th><td className="py-1.5 text-right" data-testid="r-claimed">{formatMoney(t.claimedCents)}</td></tr>
            <tr><th scope="row" className="py-1.5 text-left font-normal">Deductions supported by the evidence</th><td className="py-1.5 text-right" data-testid="r-allowed">{formatMoney(t.allowedCents)}</td></tr>
            <tr><th scope="row" className="py-1.5 text-left font-normal">Disputed{t.pendingItemizationCents > 0 ? ` (incl. ${formatMoney(t.pendingItemizationCents)} awaiting itemized invoices)` : ''}</th><td className="py-1.5 text-right" data-testid="r-disputed">{formatMoney(t.disputedCents)}</td></tr>
            <tr className="font-semibold"><th scope="row" className="py-2 text-left">{t.refundDueCents >= 0 ? 'Refund due to tenant' : 'Balance beyond the deposit'}</th><td className="py-2 text-right text-emerald-800" data-testid="r-refund">{formatMoney(Math.abs(t.refundDueCents))}</td></tr>
          </tbody>
        </table>
      </section>

      <section aria-labelledby="r-evidence" className="print-avoid-break mt-5">
        <h2 id="r-evidence" className="text-base font-semibold">How the photos are proven</h2>
        <p className="mt-1 text-sm text-slate-700">
          Every photo has a SHA-256 fingerprint computed in the browser. Change one pixel and the fingerprint changes. Of {photos.length} photos, {tier1.length} {tier1.length === 1 ? 'is' : 'are'} live captures (Tier 1: timestamped by an RFC 3161 time authority, or linked into a hash chain where marked) and {tier2.length} {tier2.length === 1 ? 'is' : 'are'} retroactive imports (Tier 2: dated by the photo&apos;s own EXIF metadata or by the tenant, so self-reported and not independently timestamped).
        </p>
      </section>

      <section aria-labelledby="r-claims" className="mt-6">
        <h2 id="r-claims" className="text-base font-semibold">Line-by-line verdicts</h2>
        <ol className="mt-3 grid gap-4">
          {result.claims.map((r, i) => {
            const claim = ws.claims.find((c) => c.id === r.claimId)
            const { before, after } = claim ? pairFor(claim, r, ws.evidence) : {}
            return (
              <li key={r.claimId} className="print-avoid-break rounded-lg border border-slate-200 p-3 sm:p-4" data-testid="report-claim">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold sm:text-base">{i + 1}. {r.description}</h3>
                  <span className="tabular text-sm font-semibold">{formatMoney(r.claimedCents)} claimed</span>
                </div>
                <p className="text-xs text-slate-600">{CATEGORY_LABELS[r.category]}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <OutcomeBadge outcome={r.outcome} />
                  <span className="tabular text-sm">Supported: <strong>{formatMoney(r.allowedCents)}</strong> · Disputed: <strong>{formatMoney(r.disputedCents)}</strong></span>
                </div>
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-slate-800">
                  {r.reasons.filter((x) => x.code !== 'invoice_not_required').map((x) => <li key={x.code + x.text}>{x.text}</li>)}
                </ul>
                {(before || after) && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <PhotoProof item={before} label="Move-in" />
                    <PhotoProof item={after} label="Move-out" />
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      <section aria-labelledby="r-final" className="print-avoid-break mt-6">
        <h2 id="r-final" className="text-base font-semibold">Final refund calculation</h2>
        <table className="tabular mt-2 w-full text-sm">
          <tbody className="divide-y divide-slate-200">
            <tr><th scope="row" className="py-1.5 text-left font-normal">Security deposit</th><td className="py-1.5 text-right">{formatMoney(t.depositCents)}</td></tr>
            {approved.map((c) => (
              <tr key={c.claimId}><th scope="row" className="py-1.5 text-left font-normal">Less: {c.description}{c.outcome === 'approved_reduced' ? ' (after depreciation)' : ''}</th><td className="py-1.5 text-right">−{formatMoney(c.allowedCents)}</td></tr>
            ))}
            {approved.length === 0 && <tr><th scope="row" className="py-1.5 text-left font-normal">Less: supported deductions</th><td className="py-1.5 text-right">{formatMoney(0)}</td></tr>}
            <tr className="font-semibold"><th scope="row" className="py-2 text-left">{t.refundDueCents >= 0 ? 'Refund due' : 'Balance beyond the deposit'}</th><td className="py-2 text-right text-emerald-800" data-testid="r-final-refund">{formatMoney(Math.abs(t.refundDueCents))}</td></tr>
          </tbody>
        </table>
        {t.pendingItemizationCents > 0 && (
          <p className="mt-2 text-xs text-slate-700">If itemized invoices arrive for the {formatMoney(t.pendingItemizationCents)} still awaiting them, those charges will be reviewed and this figure may change.</p>
        )}
      </section>

      <section aria-labelledby="r-message" className="print-avoid-break mt-6">
        <h2 id="r-message" className="text-base font-semibold">Proposed message to the landlord</h2>
        <pre className="mt-2 rounded-lg bg-slate-50 p-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap" data-testid="report-message">{proposal.body}</pre>
      </section>

      <footer className="mt-6 border-t border-slate-200 pt-3 text-xs text-slate-600">
        {ws.disclaimer} This report is arithmetic over the evidence the tenant supplied. It is not legal advice, and deposit rules vary by jurisdiction.
      </footer>
    </article>
  )
}
