import { BrandMark } from '@/components/BrandMark'
import { ProvenanceBadge, StatusBadge } from '@/components/badges'
import { ProofLines } from '@/components/ProofLines'
import { CATEGORY_LABELS } from '@/lib/audit'
import { MISSING_TEXT, describeAssumption, describeStep, explain, type AssessmentResult } from '@/lib/audit/v2'
import { buildSettlementProposal } from '@/lib/audit/v2/messages'
import { APP_NAME } from '@/lib/brand'
import { pairFor } from '@/lib/evidencePairs'
import { RETRO_FLAG_TEXT, type RetroFlag } from '@/lib/exif'
import { formatDate, formatMoney, formatUtc } from '@/lib/format'
import { proofId, proofSummary } from '@/lib/proof'
import { PROVENANCE_LABELS, isRetroactive, isServerValidated } from '@/lib/provenance'
import type { EvidenceView, WorkspaceView } from '@/lib/repo'
import { cn } from '@/lib/utils'

/** Print only: the proof details for a photo pair in one table, so a pair and its provenance fit together on a page. */
function PrintProofTable({ rows }: { rows: { label: string; item?: EvidenceView }[] }) {
  const present = rows.filter((r): r is { label: string; item: EvidenceView } => Boolean(r.item))
  if (present.length === 0) return null
  return (
    <table className="mt-2 hidden w-full border-collapse text-[10px] leading-snug print:table">
      <tbody>
        {present.map(({ label, item }) => (
          <tr key={item.id} className="border-t border-hairline align-top">
            <th scope="row" className="w-[4.5rem] py-1 pr-2 text-left font-semibold text-ink">{label}</th>
            <td className="py-1">
              <p className="flex flex-wrap items-center gap-x-2"><span className="figure font-medium text-ink">{proofId(item)}</span> <span className="text-ink-2">reported {formatUtc(item.capturedAtUtc)}</span> <ProvenanceBadge item={item} className="text-[10px]" /></p>
              <p className="figure mt-0.5 break-all text-ink-2">SHA-256 {item.sha256}</p>
              <p className="figure text-ink-2">{proofSummary(item)}</p>
              {item.flags.map((f) => <p key={f} className="text-amber-900">{RETRO_FLAG_TEXT[f as RetroFlag] ?? f}</p>)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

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
      {/* The label sits above the photo, never on it, so it cannot cover anything the photo itself shows. */}
      <p className="border-b border-hairline bg-sheet px-2.5 py-1 text-[10px] font-semibold tracking-wide text-ink-2 uppercase">{label}</p>
      <div className="relative bg-obsidian">
        {item.imageUrl ? (
          <img src={item.imageUrl} alt={`${label}: ${item.note || 'photo'}`} className="aspect-[4/3] w-full object-cover" />
        ) : (
          <div className="grid aspect-[4/3] w-full place-items-center bg-muted text-xs text-ink-3">Photo not on this device</div>
        )}
      </div>
      {/* On paper the same details are printed in one compact table under the pair (PrintProofTable). */}
      <figcaption className="grid gap-2 border-t border-hairline bg-paper p-2.5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="figure text-[11px] font-medium text-ink">{proofId(item)}</span>
          <span className="figure text-[11px] text-ink-3">Reported {formatUtc(item.capturedAtUtc)}</span>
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
      <th scope="row" className={cn('py-2 pr-3 text-left sm:pr-4', strong ? 'font-semibold text-ink' : 'font-medium text-ink-2')}>{label}</th>
      <td className={cn('figure py-2 text-right sm:whitespace-nowrap', strong ? 'text-base font-medium' : 'text-sm', tone ?? 'text-ink')} data-testid={testId}>{value}</td>
    </tr>
  )
}

/** The settlement report as an A4 folio. Screen-only controls live outside this component. */
export function ReportView({ ws, result, generatedAtUtc }: { ws: WorkspaceView; result: AssessmentResult; generatedAtUtc: string }) {
  const t = result.totals
  const proposal = buildSettlementProposal(result, { propertyLabel: ws.name, format: formatMoney })
  const items = ws.evidence
  const photos = items.filter((e) => (e.kind ?? 'photo') === 'photo')
  const documents = items.filter((e) => (e.kind ?? 'photo') !== 'photo')
  const tier1 = items.filter((e) => !isRetroactive(e.provenance))
  const tier2 = items.filter((e) => isRetroactive(e.provenance))
  const stamped = items.filter((e) => isServerValidated(e.timestamp))
  const recordedOnly = items.filter((e) => e.timestamp && !e.timestamp.simulated && !isServerValidated(e.timestamp))
  const supported = result.claims.filter((c) => c.supportedCents > 0)
  const pending = result.claims.filter((c) => c.pendingCents > 0)
  const ranged = t.pendingCents > 0
  const assumptions = new Map<string, string>()
  for (const c of result.claims) for (const a of c.assumptions) if (a.code !== 'useful_life') assumptions.set(a.code + JSON.stringify(a.values), describeAssumption(a, formatMoney))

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
              <p className="eyebrow">Security deposit settlement report</p>
            </div>
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-right text-[11px]">
            <dt className="text-ink-3">Prepared</dt>
            <dd className="figure text-ink-2">{formatUtc(generatedAtUtc)}</dd>
            <dt className="text-ink-3">Rules</dt>
            <dd className="figure text-ink-2">{result.rulesVersion}</dd>
          </dl>
        </div>
        <h2 className="mt-6 text-2xl leading-tight font-bold tracking-[-0.025em] sm:text-[28px]">{ws.name}</h2>
        <p className="mt-1 text-sm text-ink-3">{ws.addressLabel}</p>
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="border-l border-hairline pl-3">
            <dt className="eyebrow">Tenancy</dt>
            <dd className="figure mt-0.5 text-sm">{ws.lease.startISO ? formatDate(ws.lease.startISO) : 'Move-in date not given'} → {formatDate(ws.lease.endISO)}</dd>
          </div>
          <div className="border-l border-hairline pl-3">
            <dt className="eyebrow">Duration</dt>
            <dd className="figure mt-0.5 text-sm">{result.tenancyMonths === null ? 'Unknown' : `${result.tenancyMonths} months`}</dd>
          </div>
          <div className="border-l border-hairline pl-3">
            <dt className="eyebrow">Evidence</dt>
            <dd className="figure mt-0.5 text-sm">{photos.length} photos · {documents.length} documents</dd>
          </div>
        </dl>
      </header>

      <section aria-labelledby="r-summary" className="print-avoid-break mt-8">
        <h3 id="r-summary" className="eyebrow print-keep-with-next">1 · Summary</h3>
        <table className="mt-2 w-full">
          <tbody className="divide-y divide-hairline">
            <Row label="Security deposit held" value={formatMoney(t.depositCents)} testId="r-deposit" />
            <Row label="Deductions claimed by the landlord" value={formatMoney(t.claimedCents)} testId="r-claimed" />
            <Row label="Supported by what was provided" value={formatMoney(t.supportedCents)} testId="r-supported" />
            {ranged && <Row label="Waiting for itemized invoices" value={formatMoney(t.pendingCents)} testId="r-pending" tone="text-amber-800" />}
            <Row label="Not supported by the evidence or stated assumptions" value={formatMoney(t.contestedCents)} testId="r-contested" />
            <Row
              strong
              label={ranged ? 'Refund range' : t.refundIfOnlyDocumentedCents >= 0 ? 'Refund' : 'Balance beyond the deposit'}
              value={ranged ? `${formatMoney(t.refundIfPendingAllowedCents)} to ${formatMoney(t.refundIfOnlyDocumentedCents)}` : formatMoney(Math.abs(t.refundIfOnlyDocumentedCents))}
              testId="r-refund"
              tone="text-emerald-700"
            />
          </tbody>
        </table>
        {t.refundIfPendingAllowedCents < 0 && (
          <p className="mt-2 text-xs text-ink-3" data-testid="r-negative-note">A negative figure is the balance the charges would leave beyond the deposit in that scenario. It is arithmetic over the entries in this report, not an amount anyone is legally owed.</p>
        )}
        {ranged && (
          <p className="mt-2 text-xs text-ink-3">The lower figure assumes every charge waiting for an invoice is later documented and kept. The higher figure counts only what is documented now.</p>
        )}
      </section>

      <section aria-labelledby="r-evidence" className="print-avoid-break mt-8">
        <h3 id="r-evidence" className="eyebrow print-keep-with-next">2 · What the evidence does and does not show</h3>
        <ul className="mt-2 grid gap-1.5 text-sm leading-relaxed text-ink-2">
          {ws.isDemo ? (
            <li data-testid="r-demo-processing">This is a demonstration with synthetic sample images and sample data. The images were generated for the demo, not photographed. Their SHA-256 fingerprints were computed in this browser; nothing was uploaded, stored on a server or sent to a time authority. Any change to a file changes its fingerprint.</li>
          ) : (
            <li>Every file has a SHA-256 fingerprint, computed on the tenant's device and checked again by the server against the stored file. Any change to the file changes the fingerprint.</li>
          )}
          <li>
            {tier1.length} {tier1.length === 1 ? 'item was' : 'items were'} {ws.isDemo ? 'labelled as live captures, to show how that kind is presented' : 'captured live in the app'}. {tier2.length} {tier2.length === 1 ? 'was' : 'were'} imported afterwards and {tier2.length === 1 ? 'is' : 'are'} labelled “{PROVENANCE_LABELS.retro_exif}”: {tier2.length === 1 ? 'its date comes' : 'their dates come'} from the file's metadata or from the tenant.
          </li>
          <li>
            {stamped.length > 0
              ? `${stamped.length} ${stamped.length === 1 ? 'item has' : 'items have'} an RFC 3161 timestamp that the server checked against a configured time-stamping root, and against the file itself, when it was saved. Anyone can check it again with the bundle.`
              : 'No item in this report has an independent RFC 3161 timestamp that can be checked, so the dates shown are reported dates.'}{' '}
            {recordedOnly.length > 0 && `${recordedOnly.length} ${recordedOnly.length === 1 ? 'item has' : 'items have'} an RFC 3161 token that was recorded before this server checked tokens, so it has not been validated here; it can still be checked independently in the exported bundle. `}
            {ws.isDemo
              ? 'The timestamp tokens on the sample items are simulated. Their times are demonstration times: they do not show that any file existed at those times. Even a real timestamp only shows that a file existed by a time; it does not show when or where a photo was taken, or who took it.'
              : 'A timestamp shows the exact file existed by that time. It does not show when or where a photo was taken, or who took it.'}
          </li>
          <li>The evidence bundle exported with this report can be checked without {APP_NAME}; see its verify.txt.</li>
        </ul>
      </section>

      <section aria-labelledby="r-claims" className="mt-8">
        <h3 id="r-claims" className="eyebrow print-keep-with-next">3 · Line-by-line assessments</h3>
        <ol className="mt-3 grid grid-cols-1 gap-4 print:block print:space-y-3">
          {result.claims.map((r, i) => {
            const claim = ws.claims.find((c) => c.id === r.claimId)
            const { before, after } = claim ? pairFor(claim, r, ws.evidence) : {}
            const required = r.missing.filter((m) => m.required)
            return (
              <li key={r.claimId} className={cn('rounded-lg border border-hairline p-3.5 sm:p-4 print:p-3', !(before || after) && 'print-avoid-break')} data-testid="report-claim">
                {/* In print, a claim with photos may break between its text and its photo pair, never inside either. */}
                {/* keep-with-next only when photos follow: on a claim's last block it would chain claims into one unbreakable run. */}
                <div className={cn('print-avoid-break', (before || after) && 'print-keep-with-next')}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="figure text-[11px] text-ink-3">{String(i + 1).padStart(2, '0')} · {CATEGORY_LABELS[r.category]}</p>
                    <h4 className="text-[15px] font-semibold break-words">{r.description}</h4>
                  </div>
                  <span className="figure text-sm font-medium whitespace-nowrap">{formatMoney(r.claimedCents)} claimed</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StatusBadge assessment={r} />
                  <span className="text-xs text-ink-3">
                    Supported <span className="figure text-ink">{formatMoney(r.supportedCents)}</span>
                    {r.pendingCents > 0 && <> · Waiting <span className="figure text-ink">{formatMoney(r.pendingCents)}</span></>}
                    {' '}· Not supported <span className="figure text-ink">{formatMoney(r.contestedCents)}</span>
                  </span>
                </div>
                <p className="mt-2 text-sm text-ink-2">{explain(r, formatMoney)}</p>
                {required.length > 0 && (
                  <p className="mt-1 text-sm text-amber-900">Needed: {required.map((m) => MISSING_TEXT[m.code].toLowerCase()).join('; ')}.</p>
                )}
                <ol className="mt-2 grid gap-0.5 border-l border-hairline pl-3">
                  {r.steps.map((s, k) => (
                    <li key={s.code + k} className="figure text-[11.5px] text-ink-3">{describeStep(s, formatMoney)}</li>
                  ))}
                </ol>
                </div>
                {(before || after) && (
                  <div className="print-avoid-break mt-3 print:mt-2">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:mx-auto print:w-[46%] print:gap-2">
                      <PhotoProof item={before} label="Move-in" />
                      <PhotoProof item={after} label="Move-out" />
                    </div>
                    <PrintProofTable rows={[{ label: 'Move-in', item: before }, { label: 'Move-out', item: after }]} />
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      <section aria-labelledby="r-final" className="print-avoid-break mt-8">
        <h3 id="r-final" className="eyebrow print-keep-with-next">4 · Refund calculation</h3>
        <table className="mt-2 w-full">
          <tbody className="divide-y divide-hairline">
            <Row label="Security deposit" value={formatMoney(t.depositCents)} />
            {supported.map((c) => (
              <Row key={c.claimId} label={`Less: ${c.description}${c.flags.includes('age_reduction_applied') ? ' (after age adjustment)' : ''}`} value={`−${formatMoney(c.supportedCents)}`} tone="text-ink-2" />
            ))}
            {supported.length === 0 && <Row label="Less: supported deductions" value={formatMoney(0)} />}
            <Row strong label="Refund if only documented charges are kept" value={formatMoney(t.refundIfOnlyDocumentedCents)} testId="r-final-refund" tone="text-emerald-700" />
            {pending.map((c) => (
              <Row key={c.claimId} label={`Less, if documented: ${c.description}`} value={`−${formatMoney(c.pendingCents)}`} tone="text-amber-800" />
            ))}
            {ranged && <Row strong label="Refund if every pending charge is documented and kept" value={formatMoney(t.refundIfPendingAllowedCents)} testId="r-final-refund-low" />}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="r-assumptions" className="print-avoid-break mt-8">
        <h3 id="r-assumptions" className="eyebrow print-keep-with-next">5 · Assumptions</h3>
        <ul className="mt-2 grid gap-1 text-sm text-ink-2">
          {[...assumptions.values()].map((text) => <li key={text}>{text}</li>)}
          <li>
            Useful lives used for age adjustments:{' '}
            {Object.entries(ws.config.usefulLifeMonths).map(([k, v]) => `${CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS].toLowerCase()} ${v} months`).join(', ')}. These are common rules of thumb, not statute.
          </li>
          <li data-testid="r-fixed-assumptions">
            These figures use fixed, generic presets: the useful lives above, age adjustment always on, and the invoice threshold. They cannot be changed in the app and do not reflect any particular jurisdiction's rules.
          </li>
        </ul>
      </section>

      <section aria-labelledby="r-message" className="print-avoid-break mt-8">
        <h3 id="r-message" className="eyebrow print-keep-with-next">6 · Proposed message to the landlord</h3>
        <pre className="mt-2 rounded-lg border border-hairline bg-paper p-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink-2" data-testid="report-message">{proposal.body}</pre>
      </section>

      <footer className="mt-10 grid grid-cols-1 gap-6 border-t border-hairline pt-5 text-xs text-ink-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <p>{ws.disclaimer} This report is arithmetic over the evidence the tenant supplied and the assumptions listed above. It is not legal advice, it does not predict any outcome, and deposit rules vary by jurisdiction.</p>
        <div className="self-end">
          <div className="h-8 border-b border-ink-3" />
          <p className="mt-1">Tenant signature &amp; date</p>
        </div>
      </footer>
    </article>
  )
}
