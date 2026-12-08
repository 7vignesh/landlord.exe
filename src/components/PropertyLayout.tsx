import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Calculator, Camera, FileText, Layers, Loader2, TriangleAlert } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { WorkspaceProvider, useWorkspace } from '@/hooks/useWorkspace'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { resetDemo } from '@/lib/repo'
import { cn } from '@/lib/utils'

const NAV = [
  { to: 'baseline', label: 'Move-In', icon: Camera },
  { to: 'move-out', label: 'Move-Out', icon: Layers },
  { to: 'audit', label: 'Audit', icon: Calculator },
  { to: 'report', label: 'Report', icon: FileText },
] as const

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
      id={id}
      fallback={({ loading, error }) => (
        <div className="min-h-dvh bg-slate-50">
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

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-[50dvh] items-center justify-center gap-2 p-6 text-sm text-slate-600">{children}</div>
}

function Shell() {
  const { ws, error, clearError } = useWorkspace()
  const navigate = useNavigate()

  return (
    <div className="min-h-dvh bg-slate-50 pb-24 md:pb-10 print:bg-white print:pb-0">
      <SiteHeader />
      {ws.isDemo && (
        <div className="border-b border-amber-200 bg-amber-50 print:hidden" data-testid="demo-banner">
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm text-amber-950">
            <ToneBadge tone="amber">Demo</ToneBadge>
            <span className="min-w-0 flex-1">Sample data, no sign-in needed. Your edits stay in this tab and vanish when you leave.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetDemo()
                navigate('/')
              }}
            >
              Exit demo
            </Button>
          </div>
        </div>
      )}

      <div className="mx-auto w-full max-w-5xl px-4 pt-4 print:max-w-none print:px-0 print:pt-0">
        <div className="print:hidden">
          <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">{ws.name}</h1>
          <p className="text-sm text-slate-600">{ws.addressLabel}</p>

          <nav aria-label="Property sections" className="mt-3 hidden gap-1 border-b border-slate-200 md:flex">
            {NAV.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                    isActive ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-600 hover:text-slate-900',
                  )
                }
              >
                <Icon className="size-4" aria-hidden /> {label}
              </NavLink>
            ))}
          </nav>
        </div>

        {error && (
          <Alert variant="destructive" className="mt-4 print:hidden" role="alert">
            <TriangleAlert aria-hidden />
            <AlertTitle>That did not work</AlertTitle>
            <AlertDescription>
              {error}{' '}
              <button type="button" className="underline" onClick={clearError}>Dismiss</button>
            </AlertDescription>
          </Alert>
        )}

        <main className="mt-4">
          <Outlet />
        </main>
      </div>

      <nav aria-label="Property sections" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium', isActive ? 'text-emerald-800' : 'text-slate-600')
            }
          >
            <Icon className="size-5" aria-hidden /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
