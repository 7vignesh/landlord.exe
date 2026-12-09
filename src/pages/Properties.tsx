import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Building2, Loader2, Scale, ShieldCheck } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { formatDate, formatMoney } from '@/lib/format'
import { listProperties, type PropertySummary } from '@/lib/repo/backendRepo'
import { cn } from '@/lib/utils'
import { firstStep } from '@/lib/workspaceSteps'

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
        if (active) setError(e instanceof Error ? e.message : 'Could not load your properties')
      },
    )
    return () => {
      active = false
    }
  }, [auth.status])

  if (auth.status === 'loading') return <Shell><p className="flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking sign-in…</p></Shell>
  if (auth.status !== 'signed_in') return <Navigate to={`/signin?next=${encodeURIComponent('/properties')}`} replace />

  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">My Properties</h1>
          <p className="text-sm text-ink-3">Signed in as {auth.user?.email ?? auth.user?.name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/start/protect" className={buttonVariants({ variant: 'outline' })}><ShieldCheck aria-hidden /> Moving in</Link>
          <Link to="/start/dispute" className={buttonVariants()}><Scale aria-hidden /> Review deductions</Link>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="mt-4" role="alert">
          <AlertTitle>Could not load properties</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {items === null && !error && <p className="mt-6 flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading…</p>}

      {items?.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-strong bg-sheet p-8 text-center">
          <Building2 className="mx-auto size-8 text-ink-3" aria-hidden />
          <p className="mt-2 font-medium text-ink">Nothing here yet</p>
          <p className="text-sm text-ink-3">Moving in? Document the place now. Already moved out with deductions? Start from those.</p>
          <Link to={`/property/${DEMO_WORKSPACE_ID}/baseline`} className={buttonVariants({ variant: 'link' })}>Or look at the demo first</Link>
        </div>
      )}

      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {items?.map((p) => (
          <li key={p.id}>
            <Link to={`/property/${p.id}/${firstStep(p.mode)}`} className={cn('block h-full rounded-xl border border-hairline bg-sheet p-4 transition-colors hover:border-ink-3')}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="min-w-0 font-semibold break-words text-ink">{p.name}</h2>
                <ToneBadge tone="slate">{p.mode === 'dispute' ? 'Dispute' : 'Protect'}</ToneBadge>
              </div>
              {p.addressLabel && <p className="text-sm text-ink-3">{p.addressLabel}</p>}
              <p className="figure mt-2 text-sm text-ink-2">
                {p.leaseStart ? formatDate(p.leaseStart) : 'Move-in ?'} → {formatDate(p.leaseEnd)} · deposit {formatMoney(p.depositCents)}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-4 py-8">{children}</main>
    </div>
  )
}
