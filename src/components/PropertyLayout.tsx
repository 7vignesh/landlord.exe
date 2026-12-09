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
          <SiteHeader />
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
  const photos = ws.evidence.length

  return (
    <div className="min-h-dvh bg-paper pb-16 print:bg-sheet print:pb-0">
      <SiteHeader />

      {ws.isDemo && (
        <div className="border-b border-amber-200 bg-amber-50/70 print:hidden" data-testid="demo-banner">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 text-[13px] text-amber-950 sm:px-6">
            <ToneBadge tone="amber">Demo</ToneBadge>
            <span className="min-w-0 flex-1">Sample data, no sign-in needed. Edits stay in this tab and vanish when you leave.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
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

      <div className="border-b border-hairline bg-paper print:hidden">
        <div className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="eyebrow">Property workspace</p>
              <h1 className="mt-1 text-xl leading-tight font-bold tracking-[-0.02em] sm:text-2xl">{ws.name}</h1>
              <p className="mt-0.5 text-sm text-ink-3">{ws.addressLabel}</p>
            </div>
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
              <div>
                <dt className="eyebrow">Deposit</dt>
                <dd className="figure mt-0.5 text-sm font-medium text-ink">{formatMoney(ws.lease.depositCents)}</dd>
              </div>
              <div>
                <dt className="eyebrow">Tenancy</dt>
                <dd className="figure mt-0.5 text-sm text-ink-2">{ws.lease.startISO ? formatDate(ws.lease.startISO) : 'Move-in ?'} → {formatDate(ws.lease.endISO)}</dd>
              </div>
              <div>
                <dt className="eyebrow">Sealed</dt>
                <dd className="figure mt-0.5 text-sm text-ink-2">{photos} photo{photos === 1 ? '' : 's'}</dd>
              </div>
            </dl>
          </div>
          <div className="mt-4 pb-1.5">
            <WorkspaceStepper ws={ws} />
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 print:max-w-none print:px-0 print:pt-0">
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
          {/* The header and stepper stay on screen while a step's code loads. */}
          <Suspense fallback={<Centered><Loader2 className="size-4 animate-spin" aria-hidden /> Loading…</Centered>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
