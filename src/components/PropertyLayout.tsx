import { Suspense, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Loader2, LogOut, TriangleAlert } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { WorkspaceStepper } from '@/components/WorkspaceStepper'
import { ToneBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { WorkspaceProvider } from '@/components/WorkspaceProvider'
import { useWorkspace } from '@/hooks/useWorkspace'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { formatDate, formatMoney } from '@/lib/format'
import { resetDemo } from '@/lib/repo'

export function PropertyLayout() {
  const { id = '' } = useParams()
  const auth = useAuth()
  const location = useLocation()
  const isDemo = id === DEMO_WORKSPACE_ID

  if (!isDemo) {
    if (auth.status === 'loading') return <Centered><Loader2 className="size-5 animate-spin" aria-hidden /> Checking sign-in…</Centered>
    if (auth.status !== 'signed_in') return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />
  }

  return (
    <WorkspaceProvider
      key={id}
      id={id}
      fallback={({ loading, error }) => (
        <div className="min-h-dvh bg-paper">
          <SiteHeader wide />
          <Centered>
            {loading ? (
              <><Loader2 className="size-5 animate-spin" aria-hidden /> Loading property…</>
            ) : (
              <Alert variant="destructive" className="max-w-md">
                <TriangleAlert aria-hidden />
                <AlertTitle>Could not open this property</AlertTitle>
                <AlertDescription>
                  {error} <Link to="/properties" className="underline">Back to My Properties</Link>
                </AlertDescription>
              </Alert>
            )}
          </Centered>
        </div>
      )}
    >
      <Shell />
    </WorkspaceProvider>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-[50dvh] items-center justify-center gap-2 p-6 text-sm text-ink-3">{children}</div>
}

function Shell() {
  const { ws, error, clearError } = useWorkspace()
  const navigate = useNavigate()
  const photos = ws.evidence.filter((e) => (e.kind ?? 'photo') === 'photo').length
  const documents = ws.evidence.length - photos

  return (
    <div className="min-h-dvh bg-paper pb-[calc(4rem+env(safe-area-inset-bottom))] print:bg-sheet print:pb-0">
      <SiteHeader wide />

      {ws.isDemo && (
        <div className="border-b border-amber-200 bg-amber-50/70 print:hidden" data-testid="demo-banner">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-4 py-2 text-[13px] text-amber-950 sm:px-6">
            <ToneBadge tone="amber">Demo</ToneBadge>
            <span className="min-w-0 flex-1">
              <span className="sm:hidden">Sample data, no sign-in.</span>
              <span className="hidden sm:inline">Sample data, no sign-in needed. Edits stay in this tab and vanish when you leave.</span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 sm:h-8"
              onClick={() => {
                resetDemo()
                navigate('/')
              }}
            >
              <LogOut aria-hidden /> Exit demo
            </Button>
          </div>
        </div>
      )}

      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-x-8 px-4 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)] print:block print:max-w-none print:px-0">
        {/* Rental identity and stages: on top on phones, a sticky sidebar on desktop. */}
        <aside className="min-w-0 pt-5 lg:sticky lg:top-16 lg:self-start lg:pt-8 print:hidden" aria-label="Rental">
          <p className="eyebrow">{ws.mode === 'dispute' ? 'Moving out · deductions' : 'Moving in · evidence'}</p>
          <h1 className="mt-1 text-xl leading-tight font-bold tracking-[-0.03em] break-words sm:text-2xl lg:text-xl">{ws.name}</h1>
          {ws.addressLabel && <p className="mt-0.5 text-sm text-ink-3">{ws.addressLabel}</p>}
          <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 lg:mb-5 lg:grid lg:gap-y-3 lg:rounded-2xl lg:border lg:border-hairline lg:bg-sheet lg:p-4">
            <div>
              <dt className="eyebrow">Deposit</dt>
              <dd className="figure mt-0.5 text-sm font-medium text-ink">{formatMoney(ws.lease.depositCents)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Tenancy</dt>
              <dd className="figure mt-0.5 text-sm text-ink-2">{ws.lease.startISO ? formatDate(ws.lease.startISO) : 'Move-in not given'} → {formatDate(ws.lease.endISO)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Evidence</dt>
              <dd className="figure mt-0.5 text-sm text-ink-2">
                {photos} photo{photos === 1 ? '' : 's'}
                {documents > 0 && ` · ${documents} document${documents === 1 ? '' : 's'}`}
              </dd>
            </div>
          </dl>
          <div className="mt-4 lg:mt-0">
            <WorkspaceStepper ws={ws} />
          </div>
        </aside>

        <div className="min-w-0 pt-5 lg:pt-8 print:pt-0">
          {error && (
            <Alert variant="destructive" className="mb-4 print:hidden" role="alert">
              <TriangleAlert aria-hidden />
              <AlertTitle>That did not work</AlertTitle>
              <AlertDescription>
                {error}{' '}
                <button type="button" className="underline" onClick={clearError}>Dismiss</button>
              </AlertDescription>
            </Alert>
          )}
          <main>
            {/* The sidebar stays on screen while a step's code loads. */}
            <Suspense fallback={<Centered><Loader2 className="size-4 animate-spin" aria-hidden /> Loading…</Centered>}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </div>
  )
}
