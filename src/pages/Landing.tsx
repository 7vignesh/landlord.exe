import { Link } from 'react-router-dom'
import { ArrowRight, Camera, FileCheck2, History, Play, Scale } from 'lucide-react'
import { Wordmark } from '@/components/BrandMark'
import { PrivacyBanner } from '@/components/PrivacyBanner'
import { Receipt, ReceiptLine } from '@/components/Receipt'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge } from '@/components/badges'
import { buttonVariants } from '@/components/ui/button'
import { assessmentInputFrom, runAssessment } from '@/lib/audit/v2'
import { APP_SECONDARY_TAGLINE, APP_TAGLINE } from '@/lib/brand'
import { DEMO_WORKSPACE_ID, getDemoWorkspace } from '@/lib/demo/seed'
import { formatDate, formatMoney } from '@/lib/format'
import { PROVENANCE_LABELS } from '@/lib/provenance'
import { resetDemo } from '@/lib/repo'
import { cn } from '@/lib/utils'

// Every figure on this page comes from the real engine run over the Unit 4B demo seed, so it can never drift from the demo.
const DEMO = getDemoWorkspace()
const DEMO_AUDIT = runAssessment(assessmentInputFrom(DEMO))
const PENDING = DEMO_AUDIT.claims.filter((c) => c.status === 'documentation_pending')

/** Protect, Dispute, Verify: one sentence each, in plain words. */
const PATHS = [
  {
    key: 'protect',
    icon: Camera,
    step: '01',
    title: "I'm moving in",
    body: 'Photograph each room before you unpack. Every photo is fingerprinted on your phone, so any later edit shows. At move-out, line up the same shots.',
    to: '/start/protect',
    cta: 'Document my rental',
  },
  {
    key: 'dispute',
    icon: Scale,
    step: '02',
    title: "I'm moving out",
    body: 'Enter the deductions you were charged. See which ones your evidence supports, which are waiting for an invoice, and the refund range that follows.',
    to: '/start/dispute',
    cta: 'Review my deductions',
  },
  {
    key: 'verify',
    icon: FileCheck2,
    step: '03',
    title: 'Someone sent me a bundle',
    body: 'Check an evidence bundle in your browser, without an account. Nothing is uploaded. You can also check it yourself with OpenSSL.',
    to: '/verify',
    cta: 'Check a bundle',
  },
] as const

/** The hero receipt: Unit 4B, reconciled by the engine. */
function DemoReceipt() {
  const t = DEMO_AUDIT.totals
  return (
    <div className="enter relative mx-auto w-full max-w-md lg:mx-0 lg:justify-self-end" data-testid="hero-preview">
      <Receipt label="Unit 4B deposit reconciliation, from the demo">
        <div className="px-6 pt-5 pb-3 text-center">
          <p className="figure text-[11px] tracking-[0.18em] text-ink-3 uppercase">Unit 4B · move-out receipt</p>
          <p className="figure mt-1 text-xs text-ink-3">{formatDate(DEMO.lease.startISO)} → {formatDate(DEMO.lease.endISO)} · {DEMO_AUDIT.tenancyMonths} months</p>
        </div>
        <dl className="receipt-rule mx-6 divide-y divide-dashed divide-hairline">
          <ReceiptLine label="Security deposit" value={formatMoney(t.depositCents)} />
          <ReceiptLine label="Deductions claimed" value={formatMoney(t.claimedCents)} tone="text-ink-2" />
          <ReceiptLine label="Supported by the evidence" value={formatMoney(t.supportedCents)} tone="text-ink-2" />
          {t.pendingCents > 0 && (
            <ReceiptLine
              label="Waiting for invoices"
              value={formatMoney(t.pendingCents)}
              tone="text-amber-800"
              note={<span className="figure">Error 404: Supporting invoice not found ({PENDING.length} {PENDING.length === 1 ? 'charge' : 'charges'})</span>}
            />
          )}
          <ReceiptLine label="Not supported by the evidence" value={formatMoney(t.contestedCents)} tone="text-ink-2" />
        </dl>
        <div className="receipt-rule mx-6 mt-1 py-4">
          {/* The answer the visitor came for, so it gets the strongest weight on the slip. */}
          <div className="rounded-xl border border-lime-ink/25 bg-lime-wash px-4 py-3">
            <p className="text-sm font-semibold text-ink">Estimated refund {t.pendingCents > 0 ? 'range' : ''}</p>
            <p className="figure mt-1 text-[1.7rem] leading-tight font-semibold tracking-[-0.03em] text-ink sm:text-[2rem]" data-testid="hero-refund">
              {/* Engine figures only, split so a narrow screen breaks before the second figure, never inside one. */}
              {t.pendingCents > 0 ? (
                <><span className="whitespace-nowrap">{formatMoney(t.refundIfPendingAllowedCents)}</span> <span className="whitespace-nowrap"><span className="text-ink-3">{'\u2013'}</span> {formatMoney(t.refundIfOnlyDocumentedCents)}</span></>
              ) : (
                <span className="whitespace-nowrap">{formatMoney(t.refundIfOnlyDocumentedCents)}</span>
              )}
            </p>
          </div>
        </div>
        <p className="mx-6 border-t border-hairline pt-3 pb-5 text-xs text-ink-3">
          Illustrative scenario from the Unit 4B demo, worked out by the same fixed rules as your own rental. An estimate from sample evidence, not a guaranteed refund and not legal advice.
        </p>
      </Receipt>
      <p className="figure mt-3 text-center text-[11px] text-ink-3">rules {DEMO_AUDIT.rulesVersion} · {DEMO.evidence.length} sample photos · {DEMO_AUDIT.claims.length} charges</p>
    </div>
  )
}

export default function Landing() {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main>
        <section className="overflow-hidden border-b border-hairline">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-12 px-4 pt-12 pb-16 sm:px-6 md:pt-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16 lg:pt-24 lg:pb-24">
            <div className="min-w-0">
              <p className="figure inline-flex items-center gap-2 rounded-full border border-hairline bg-sheet px-3 py-1 text-xs text-ink-2">
                <span className="inline-block size-2 rounded-full bg-lime ring-1 ring-ink/20" aria-hidden /> {APP_TAGLINE}
              </p>
              <h1 className="mt-5 text-[2.6rem] leading-[0.98] font-bold tracking-[-0.045em] text-balance sm:text-6xl lg:text-[4.6rem]">
                Your landlord&apos;s maths <span className="whitespace-nowrap">isn&apos;t mathing.</span>
              </h1>
              <p className="mt-6 max-w-lg text-lg text-ink-2 sm:text-xl">Protect your rental deposit. Keep the evidence, question the deductions and know where your money went.</p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  to={`/property/${DEMO_WORKSPACE_ID}/baseline`}
                  onClick={() => resetDemo()}
                  className={cn(buttonVariants({ size: 'lg' }), 'h-13 bg-lime px-6 text-base text-on-lime hover:bg-lime/85 dark:bg-lime dark:text-on-lime')}
                  data-testid="launch-demo"
                >
                  <Play aria-hidden /> Try the live demo
                </Link>
                <p className="text-sm text-ink-3 sm:max-w-[15rem]">No account needed. Sample data that stays in this browser.</p>
              </div>
              <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap" role="group" aria-label="Start with your own rental">
                <Link to="/start/protect" className={cn(buttonVariants({ variant: 'outline' }), 'h-11 justify-between px-4 sm:justify-center')}>
                  Document my rental <ArrowRight aria-hidden />
                </Link>
                <Link to="/start/dispute" className={cn(buttonVariants({ variant: 'outline' }), 'h-11 justify-between px-4 sm:justify-center')}>
                  Review my deductions <ArrowRight aria-hidden />
                </Link>
              </div>
            </div>
            <DemoReceipt />
          </div>
        </section>

        <section aria-labelledby="paths-heading" className="border-b border-hairline bg-sheet">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
            <p className="eyebrow">How it works</p>
            <h2 id="paths-heading" className="mt-1 max-w-2xl text-3xl font-bold tracking-[-0.035em] sm:text-4xl">Three ways in. No jargon required.</h2>
            <ol className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-3">
              {PATHS.map(({ key, icon: Icon, step, title, body, to, cta }) => (
                <li key={key} className="min-w-0">
                  <Link to={to} className="group flex h-full flex-col rounded-2xl border border-hairline bg-paper p-6 transition-colors duration-150 hover:border-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" data-testid={`entry-${key}`}>
                    <div className="flex items-center justify-between">
                      <span className="grid size-10 place-items-center rounded-xl bg-ink text-paper"><Icon className="size-5" aria-hidden /></span>
                      <span className="figure text-xs text-ink-3">{step}</span>
                    </div>
                    <h3 className="mt-5 text-lg font-bold tracking-[-0.02em]">{title}</h3>
                    <p className="mt-2 flex-1 text-sm text-ink-2">{body}</p>
                    <span className="mt-5 flex items-center gap-1 text-sm font-semibold text-ink">
                      {cta} <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
            <p className="mt-6 max-w-2xl rounded-xl border border-dashed border-strong bg-paper p-4 text-sm text-ink-2">
              <span className="font-semibold text-ink">No move-in photos?</span> Start anyway. Older photos from your camera roll and documents like the rental agreement still help; they are simply labelled as self-reported, because their dates come from the file or from you.
            </p>
          </div>
        </section>

        <section aria-labelledby="receipts-heading" className="border-b border-hairline">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
            <p className="eyebrow">We&apos;ve got receipts</p>
            <h2 id="receipts-heading" className="mt-1 max-w-2xl text-3xl font-bold tracking-[-0.035em] sm:text-4xl">Honest labels on every photo.</h2>
            <p className="mt-3 max-w-2xl text-ink-2">A photo taken in the app and a photo imported later are not the same evidence, so they never look the same.</p>
            <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="surface p-6">
                <span className="grid size-10 place-items-center rounded-xl border border-hairline bg-paper text-ink"><Camera className="size-5" aria-hidden /></span>
                <h3 className="mt-4 text-lg font-bold tracking-[-0.02em]">Take a new photo</h3>
                <ToneBadge tone="slate" className="mt-2">{PROVENANCE_LABELS.live_chain}</ToneBadge>
                <p className="mt-3 text-sm text-ink-2">
                  Fingerprinted the moment you take it and added to your property&apos;s tamper-evident chain, which shows the order of your photos. It does not prove an outside time; independent timestamping is only used when a time authority is configured, and it is not available yet.
                </p>
              </div>
              <div className="surface border-dashed p-6">
                <span className="grid size-10 place-items-center rounded-xl border border-hairline bg-paper text-amber-800"><History className="size-5" aria-hidden /></span>
                <h3 className="mt-4 text-lg font-bold tracking-[-0.02em]">Import older photos</h3>
                <ToneBadge tone="amber" className="mt-2">{PROVENANCE_LABELS.retro_exif}</ToneBadge>
                <p className="mt-3 text-sm text-ink-2">Photos you already have. The date comes from the photo&apos;s own metadata or from you, which anyone can edit, so it is always shown as self-reported.</p>
              </div>
            </div>
          </div>
        </section>

        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <PrivacyBanner />
        </div>
      </main>
      <footer className="border-t border-hairline bg-sheet">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <Wordmark className="text-base" />
            <p className="mt-1">{APP_SECONDARY_TAGLINE}</p>
          </div>
          <p className="max-w-md text-xs">Arithmetic over your evidence, by fixed published rules. Not legal advice; deposit rules vary by jurisdiction. MIT licensed.</p>
        </div>
      </footer>
    </div>
  )
}
