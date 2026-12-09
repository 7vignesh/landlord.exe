import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, FileCheck2, Play, Scale, ShieldCheck } from 'lucide-react'
import { BrandMark } from '@/components/BrandMark'
import { PrivacyBanner } from '@/components/PrivacyBanner'
import { SiteHeader } from '@/components/SiteHeader'
import { ProvenanceBadge, ToneBadge } from '@/components/badges'
import { buttonVariants } from '@/components/ui/button'
import { assessmentInputFrom, runAssessment } from '@/lib/audit/v2'
import { APP_DESCRIPTOR, APP_NAME, APP_TAGLINE } from '@/lib/brand'
import { DEMO_WORKSPACE_ID, getDemoWorkspace } from '@/lib/demo/seed'
import { formatDate, formatMoney } from '@/lib/format'
import { PROVENANCE_LABELS } from '@/lib/provenance'
import { resetDemo } from '@/lib/repo'
import { cn } from '@/lib/utils'

// The preview card is computed by the real audit engine from the demo seed, so it can never drift from the demo.
const DEMO = getDemoWorkspace()
const DEMO_AUDIT = runAssessment(assessmentInputFrom(DEMO))
const DEMO_PHOTOS = DEMO.evidence.length

/** The three reasons people arrive. Each opens one path; nothing else is needed to start. */
const ENTRIES = [
  {
    key: 'protect',
    icon: ShieldCheck,
    eyebrow: 'Protect',
    title: 'I am moving in',
    body: 'Photograph each room now. Each photo is fingerprinted on your phone and, where a time authority is available, timestamped. At move-out, line up the same angles.',
    to: '/start/protect',
    cta: 'Document my place',
  },
  {
    key: 'dispute',
    icon: Scale,
    eyebrow: 'Dispute',
    title: 'My landlord kept part of my deposit',
    body: 'Start from their deductions, with or without move-in photos. See which charges your evidence supports, what is still missing, and a fair refund range.',
    to: '/start/dispute',
    cta: 'Review deductions',
  },
  {
    key: 'verify',
    icon: FileCheck2,
    eyebrow: 'Verify',
    title: 'Someone sent me a bundle',
    body: 'Check a ClearDeposit evidence bundle in your browser, without an account. Nothing is uploaded. Or check it yourself with OpenSSL.',
    to: '/verify',
    cta: 'Check a bundle',
  },
] as const
function ReconciliationPreview() {
  const t = DEMO_AUDIT.totals
  const ranged = t.pendingCents > 0
  const rows = [
    { label: 'Deposit held', value: formatMoney(t.depositCents), tone: 'text-ink' },
    { label: 'Deductions claimed', value: formatMoney(t.claimedCents), tone: 'text-ink-2' },
    { label: 'Not supported by the evidence', value: formatMoney(t.contestedCents), tone: 'text-emerald-700' },
    ...(ranged ? [{ label: 'Waiting for invoices', value: formatMoney(t.pendingCents), tone: 'text-amber-800' }] : []),
  ]
  const seededBadges = [DEMO.evidence.find((e) => e.provenance === 'live_tsa'), DEMO.evidence.find((e) => e.provenance === 'live_chain'), DEMO.evidence.find((e) => e.provenance === 'retro_exif')].filter(
    (e): e is NonNullable<typeof e> => Boolean(e),
  )
  return (
    <figure className="surface min-w-0 overflow-hidden" aria-label="Unit 4B deposit reconciliation preview" data-testid="hero-preview">
      <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4">
        <div className="min-w-0">
          <p className="eyebrow">Live preview · Unit 4B</p>
          <p className="mt-0.5 text-sm font-semibold text-ink">Deposit reconciliation</p>
          <p className="figure mt-0.5 text-xs text-ink-3">{formatDate(DEMO.lease.startISO)} → {formatDate(DEMO.lease.endISO)} · {DEMO_AUDIT.tenancyMonths} mo</p>
        </div>
        <ToneBadge tone="slate">Rules {DEMO_AUDIT.rulesVersion}</ToneBadge>
      </div>

      <dl className="divide-y divide-hairline px-5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-3 py-2.5">
            <dt className="text-sm text-ink-3">{r.label}</dt>
            <dd className={cn('figure text-sm font-medium sm:text-base', r.tone)}>{r.value}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 py-3.5">
          <dt className="text-sm font-semibold text-ink">{ranged ? 'Refund range' : 'Refund'}</dt>
          <dd className="figure text-2xl font-medium tracking-[-0.02em] text-emerald-700 sm:text-[28px]">{ranged ? `${formatMoney(t.refundIfPendingAllowedCents)} – ${formatMoney(t.refundIfOnlyDocumentedCents)}` : formatMoney(t.refundIfOnlyDocumentedCents)}</dd>
        </div>
      </dl>

      <figcaption className="border-t border-hairline bg-paper px-5 py-3.5">
        <p className="text-xs font-semibold text-ink-2">{DEMO_PHOTOS} photos with SHA-256 fingerprints · {DEMO_AUDIT.claims.length} charges assessed</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {seededBadges.map((e) => (
            <ProvenanceBadge key={e.id} item={{ provenance: e.provenance, timestamp: e.simulatedTimestamp ? { ...e.simulatedTimestamp } : undefined }} />
          ))}
        </div>
      </figcaption>
    </figure>
  )
}

export default function Landing() {
  const navigate = useNavigate()
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main>
        <section className="border-b border-hairline">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-4 py-12 sm:px-6 md:py-20 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center lg:gap-14">
            <div className="min-w-0">
              <p className="eyebrow flex items-center gap-2"><span className="inline-block size-1.5 rounded-full bg-signal" aria-hidden /> {APP_NAME} · {APP_DESCRIPTOR}</p>
              <h1 className="mt-4 text-[2.15rem] leading-[1.08] font-bold tracking-[-0.025em] text-balance sm:text-5xl lg:text-[3.4rem]">{APP_TAGLINE}</h1>
              <p className="mt-5 max-w-xl text-base text-ink-2 sm:text-lg">
                Document your rental, challenge deductions your evidence does not support, and settle with a record anyone can check. Fixed, published rules; no guesses, and no legal advice.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Link
                  to={`/property/${DEMO_WORKSPACE_ID}/baseline`}
                  onClick={() => resetDemo()}
                  className={cn(buttonVariants({ size: 'lg' }), 'h-12 px-5 text-[15px]')}
                  data-testid="launch-demo"
                >
                  <Play aria-hidden /> Launch Live Move-Out Demo (Unit 4B)
                </Link>
                <button type="button" onClick={() => navigate('/properties')} className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'h-12 px-5 text-[15px]')}>
                  Sign In / My Properties <ArrowRight aria-hidden />
                </button>
              </div>
              <p className="mt-3 text-sm text-ink-3">No account needed for the demo. Sample data; nothing is uploaded.</p>
            </div>
            <ReconciliationPreview />
          </div>
        </section>

        <section aria-labelledby="paths-heading" className="border-b border-hairline bg-sheet">
          <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
            <h2 id="paths-heading" className="text-2xl font-bold tracking-[-0.02em]">Where are you?</h2>
            <ul className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-3">
              {ENTRIES.map(({ key, icon: Icon, eyebrow, title, body, to, cta }) => (
                <li key={key} className="min-w-0">
                  <Link to={to} className="group flex h-full flex-col rounded-2xl border border-hairline bg-paper p-5 transition-colors duration-150 hover:border-ink sm:p-6" data-testid={`entry-${key}`}>
                    <span className="grid size-9 place-items-center rounded-lg border border-hairline bg-sheet text-ink"><Icon className="size-4" aria-hidden /></span>
                    <p className="eyebrow mt-4">{eyebrow}</p>
                    <h3 className="mt-0.5 text-base font-semibold">{title}</h3>
                    <p className="mt-1.5 flex-1 text-sm text-ink-3">{body}</p>
                    <span className="mt-4 flex items-center gap-1 text-sm font-semibold text-ink">{cta} <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-12 sm:px-6">
          <section aria-labelledby="tiers-heading" className="surface p-5 sm:p-6">
            <p className="eyebrow">Evidence tiers</p>
            <h2 id="tiers-heading" className="mt-1 text-lg font-bold tracking-[-0.02em]">Two kinds of evidence, never mixed up</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-hairline bg-paper p-4">
                <p className="figure text-xs text-ink-3">Tier 1</p>
                <ToneBadge tone="emerald" className="mt-2">{PROVENANCE_LABELS.live_tsa}</ToneBadge>
                <p className="mt-2 text-sm text-ink-2">Taken in the app and fingerprinted on the spot. With a time authority, a token shows the exact file existed by that time; without one, it joins a labelled hash chain.</p>
              </div>
              <div className="rounded-xl border border-hairline bg-paper p-4">
                <p className="figure text-xs text-ink-3">Tier 2</p>
                <ToneBadge tone="amber" className="mt-2">{PROVENANCE_LABELS.retro_exif}</ToneBadge>
                <p className="mt-2 text-sm text-ink-2">Imported later. The date comes from the photo&apos;s own metadata, which anyone can edit, so it is always shown as self-reported.</p>
              </div>
            </div>
          </section>
          <PrivacyBanner />
        </div>
      </main>
      <footer className="border-t border-hairline">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-ink-3 sm:px-6">
          <span className="flex items-center gap-2 font-semibold text-ink"><BrandMark className="size-5" /> {APP_NAME}</span>
          <span className="max-w-xl">Arithmetic over your evidence. Not legal advice; deposit rules vary by jurisdiction. MIT licensed.</span>
        </div>
      </footer>
    </div>
  )
}
