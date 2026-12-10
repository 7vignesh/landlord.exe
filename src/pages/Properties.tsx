import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ArrowRight, Camera, Loader2, Play, Scale } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useAuth } from '@/hooks/useAuth'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { formatDate, formatMoney } from '@/lib/format'
import { listProperties, type PropertySummary } from '@/lib/repo/backendRepo'
import { cn } from '@/lib/utils'

/** What to do next in a rental, from counts the dashboard already has. */
function nextStep(p: PropertySummary): { label: string; to: string } {
  const { moveInPhotos, moveOutPhotos, charges } = p.progress
  if (p.mode === 'dispute') {
    if (charges === 0) return { label: 'Enter the deductions', to: 'audit' }
    return { label: 'Review the deductions', to: 'audit' }
  }
  if (moveInPhotos === 0) return { label: 'Add move-in photos', to: 'baseline' }
  if (moveOutPhotos === 0) return { label: 'Compare at move-out', to: 'move-out' }
  if (charges === 0) return { label: 'Add any deductions', to: 'audit' }
  return { label: 'Open the report', to: 'report' }
}

function plural(n: number, one: string) {
  return `${n} ${one}${n === 1 ? '' : 's'}`
}

/** The two ways to start, as big plain-language choices. */
function StartChoices({ compact = false }: { compact?: boolean }) {
  const items = [
    { to: '/start/protect', icon: Camera, title: "I'm moving in", body: 'Document a new rental, room by room.', testId: 'start-protect' },
    { to: '/start/dispute', icon: Scale, title: "I'm moving out", body: 'Review deductions, even without earlier photos.', testId: 'start-dispute' },
  ]
  return (
    <div className={cn('grid grid-cols-1 gap-2', compact ? 'sm:grid-cols-2 lg:w-[34rem]' : 'sm:grid-cols-2')}>
      {items.map(({ to, icon: Icon, title, body, testId }) => (
        <Link
          key={to}
          to={to}
          data-testid={testId}
          className="group flex min-h-16 items-center gap-3 rounded-2xl border border-hairline bg-sheet p-3 pr-4 transition-colors duration-150 hover:border-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-paper"><Icon className="size-5" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-ink">{title}</span>
            <span className="block text-xs text-ink-3">{body}</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
        </Link>
      ))}
    </div>
  )
}

export default function Properties() {
  const auth = useAuth()
  const [items, setItems] = useState<PropertySummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (auth.status !== 'signed_in') return
    let active = true
    listProperties().then(
      (list) => {
        if (active) {
          setItems(list)
          setError(null)
        }
      },
      (e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Could not load your rentals')
      },
    )
    return () => {
      active = false
    }
  }, [auth.status])

  if (auth.status === 'loading') return <Shell><p className="flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking sign-in…</p></Shell>
  if (auth.status !== 'signed_in') return <Navigate to={`/signin?next=${encodeURIComponent('/properties')}`} replace />

  const empty = items?.length === 0
  return (
    <Shell>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-[-0.035em] text-ink">My Properties</h1>
          <p className="mt-1 text-sm break-words text-ink-3">Signed in as {auth.user?.email ?? auth.user?.name}</p>
        </div>
        {!empty && <StartChoices compact />}
      </div>

      {error && (
        <Alert variant="destructive" className="mt-6" role="alert">
          <AlertTitle>Could not load your rentals</AlertTitle>
          <AlertDescription>{error} Reload the page to try again.</AlertDescription>
        </Alert>
      )}

      {items === null && !error && (
        <ul className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2" aria-busy="true" aria-label="Loading your rentals">
          {[0, 1].map((i) => (
            <li key={i} className="h-36 animate-pulse rounded-2xl border border-hairline bg-sheet motion-reduce:animate-none" />
          ))}
        </ul>
      )}

      {empty && (
        <section className="mt-8 rounded-3xl border border-hairline bg-sheet p-6 sm:p-10" aria-labelledby="empty-heading">
          <p className="eyebrow">No rentals yet</p>
          <h2 id="empty-heading" className="mt-1 max-w-lg text-2xl font-bold tracking-[-0.03em] sm:text-3xl">Where are you in your tenancy?</h2>
          <p className="mt-2 max-w-lg text-sm text-ink-2">Pick one to start. You can add photos, documents and deductions later, in any order.</p>
          <div className="mt-6">
            <StartChoices />
          </div>
          <Link to={`/property/${DEMO_WORKSPACE_ID}/baseline`} className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink underline-offset-4 hover:underline">
            <Play className="size-4" aria-hidden /> Or try the demo first
          </Link>
        </section>
      )}

      {items && items.length > 0 && (
        <ul className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Your rentals">
          {items.map((p) => {
            const next = nextStep(p)
            const { moveInPhotos, moveOutPhotos, documents, charges } = p.progress
            return (
              <li key={p.id} className="min-w-0">
                <Link
                  to={`/property/${p.id}/${next.to}`}
                  className="group flex h-full flex-col rounded-2xl border border-hairline bg-sheet p-5 transition-colors duration-150 hover:border-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold tracking-[-0.02em] break-words text-ink">{p.name}</h2>
                      {p.addressLabel && <p className="text-sm text-ink-3">{p.addressLabel}</p>}
                    </div>
                    <ToneBadge tone="slate">{p.mode === 'dispute' ? 'Reviewing deductions' : 'Documenting'}</ToneBadge>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-dashed border-hairline pt-4">
                    <Fact label="Deposit">{formatMoney(p.depositCents)}</Fact>
                    <Fact label="Tenancy">{p.leaseStart ? formatDate(p.leaseStart) : '?'} → {formatDate(p.leaseEnd)}</Fact>
                    <Fact label="Evidence">
                      {p.mode === 'protect' ? `${moveInPhotos} in · ${moveOutPhotos} out` : plural(moveInPhotos + moveOutPhotos, 'photo')}
                      {documents > 0 && ` · ${plural(documents, 'doc')}`}
                    </Fact>
                    <Fact label="Deductions">{charges === 0 ? 'None yet' : plural(charges, 'charge')}</Fact>
                  </dl>
                  <span className="mt-5 flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm font-semibold text-ink">
                    Next: {next.label} <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Shell>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{label}</dt>
      <dd className="figure mt-0.5 text-sm text-ink-2">{children}</dd>
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-4 pt-8 pb-16 sm:px-6 sm:pt-12">{children}</main>
    </div>
  )
}
