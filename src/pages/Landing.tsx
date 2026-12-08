import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Calculator, Camera, Layers, Play } from 'lucide-react'
import { PrivacyBanner } from '@/components/PrivacyBanner'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge } from '@/components/badges'
import { buttonVariants } from '@/components/ui/button'
import { APP_NAME, APP_TAGLINE } from '@/lib/brand'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { resetDemo } from '@/lib/repo'
import { PROVENANCE_LABELS } from '@/lib/provenance'
import { cn } from '@/lib/utils'

const STEPS = [
  {
    icon: Camera,
    title: 'Prove how it looked',
    body: 'Photograph each room at move-in. Every photo is hashed (SHA-256) in your browser and stamped with an RFC 3161 timestamp. Already moved in? Import your camera-roll photos and keep their EXIF dates, honestly labelled as self-reported.',
  },
  {
    icon: Layers,
    title: 'Match the angle at move-out',
    body: 'Your move-in photo floats over the camera as a ghost overlay, so the move-out shot lines up exactly. Then drag the before/after slider.',
  },
  {
    icon: Calculator,
    title: 'Audit every deduction',
    body: 'Enter what your landlord claims. Pre-existing damage, wear and tear, and missing invoices are flagged by fixed rules, not guesswork. Export a polite settlement packet.',
  },
] as const

export default function Landing() {
  const navigate = useNavigate()
  return (
    <div className="min-h-dvh bg-slate-50">
      <SiteHeader />
      <main>
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 md:grid-cols-[1.2fr_1fr] md:items-center md:py-16">
            <div>
              <p className="mb-3 text-sm font-medium text-emerald-800">{APP_NAME} · rental deposit protection</p>
              <h1 className="text-3xl font-bold tracking-tight text-balance text-slate-900 sm:text-4xl">{APP_TAGLINE}</h1>
              <p className="mt-4 max-w-xl text-base text-slate-600">
                Landlords often keep part of a deposit for damage that was already there, normal wear, or work they never itemized. Bring dated evidence and a calm, factual calculation to the conversation.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Link
                  to={`/property/${DEMO_WORKSPACE_ID}/baseline`}
                  onClick={() => resetDemo()}
                  className={cn(buttonVariants({ size: 'lg' }), 'h-11 px-5 text-base')}
                  data-testid="launch-demo"
                >
                  <Play aria-hidden /> Launch Live Move-Out Demo (Unit 4B)
                </Link>
                <button
                  type="button"
                  onClick={() => navigate('/properties')}
                  className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'h-11 px-5 text-base')}
                >
                  Sign In / My Properties <ArrowRight aria-hidden />
                </button>
              </div>
              <p className="mt-3 text-sm text-slate-600">No account needed for the demo. Sample data, nothing is uploaded.</p>
            </div>

            <figure className="rounded-2xl border border-slate-200 bg-slate-50 p-3" aria-label="Before and after example">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <img src="/demo/kitchen-move-in.svg" alt="Kitchen countertop at move-in with a burn mark" className="aspect-[4/3] w-full rounded-lg border border-slate-200 object-cover" />
                  <figcaption className="mt-1 text-xs font-medium text-slate-700">Move-in, 01 Sep 2023</figcaption>
                </div>
                <div>
                  <img src="/demo/kitchen-move-out.svg" alt="The same countertop at move-out with the same burn mark" className="aspect-[4/3] w-full rounded-lg border border-slate-200 object-cover" />
                  <figcaption className="mt-1 text-xs font-medium text-slate-700">Move-out, 01 Sep 2025</figcaption>
                </div>
              </div>
              <p className="mt-3 text-sm text-slate-700">
                Landlord claims <strong>₹5,400</strong> for the burn mark. The move-in photo shows it was already there.
              </p>
              <ToneBadge tone="rose" className="mt-2">Disputed: Pre-Existing Defect</ToneBadge>
            </figure>
          </div>
        </section>

        <div className="mx-auto w-full max-w-5xl space-y-8 px-4 py-10">
          <section aria-labelledby="how-heading">
            <h2 id="how-heading" className="text-xl font-semibold text-slate-900">How it works</h2>
            <ol className="mt-4 grid gap-4 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2">
                    <span className="grid size-7 place-items-center rounded-full bg-slate-900 text-xs font-semibold text-white">{i + 1}</span>
                    <Icon className="size-4 text-emerald-800" aria-hidden />
                    <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
                  </div>
                  <p className="mt-2 text-sm text-slate-600">{body}</p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="tiers-heading" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 id="tiers-heading" className="text-base font-semibold text-slate-900">Two kinds of evidence, never mixed up</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <ToneBadge tone="emerald">{PROVENANCE_LABELS.live_tsa}</ToneBadge>
                <p className="mt-2 text-sm text-slate-700">Taken in the app. The photo&apos;s hash is stamped by an independent time authority, so the time does not rest on your word or your phone clock.</p>
              </div>
              <div className="rounded-lg border border-amber-300 bg-amber-50/60 p-3">
                <ToneBadge tone="amber">{PROVENANCE_LABELS.retro_exif}</ToneBadge>
                <p className="mt-2 text-sm text-slate-700">Imported later. The date comes from the photo&apos;s own metadata, which anyone can edit, so it is always shown as self-reported.</p>
              </div>
            </div>
          </section>

          <PrivacyBanner />
        </div>
      </main>
      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-600">
        {APP_NAME} produces arithmetic over your evidence. It is not legal advice, and deposit rules vary by jurisdiction. MIT licensed.
      </footer>
    </div>
  )
}
