import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { useWorkspace } from '@/hooks/useWorkspace'
import { firstStep } from '@/lib/workspaceSteps'
import { Loader2 } from 'lucide-react'
import { PropertyLayout } from '@/components/PropertyLayout'
import { SiteHeader } from '@/components/SiteHeader'
import { buttonVariants } from '@/components/ui/button'
import Landing from '@/pages/Landing'

// Pages other than the landing page load on demand to keep the first load small.
const SignIn = lazy(() => import('@/pages/SignIn'))
const Properties = lazy(() => import('@/pages/Properties'))
const Baseline = lazy(() => import('@/pages/Baseline'))
const MoveOut = lazy(() => import('@/pages/MoveOut'))
const Audit = lazy(() => import('@/pages/Audit'))
const Report = lazy(() => import('@/pages/Report'))
const Share = lazy(() => import('@/pages/Share'))
const Start = lazy(() => import('@/pages/Start'))
const Evidence = lazy(() => import('@/pages/Evidence'))
const Verify = lazy(() => import('@/pages/Verify'))

function Loading() {
  return (
    <div className="flex min-h-[40dvh] items-center justify-center gap-2 text-sm text-ink-3">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
    </div>
  )
}

/** /property/:id opens the first step for the workspace's mode. */
function FirstStep() {
  const { ws } = useWorkspace()
  return <Navigate to={firstStep(ws.mode)} replace />
}

function NotFound() {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto max-w-xl px-4 py-16 sm:py-24">
        <p className="figure text-xs text-ink-3">Error 404 {'\u00b7'} page not found</p>
        <h1 className="mt-2 text-3xl font-bold tracking-[-0.035em] text-balance text-ink sm:text-4xl">This page disappeared. Hopefully your deposit didn&apos;t.</h1>
        <p className="mt-3 text-ink-2">The address may be mistyped, or the page has moved. Your rentals and evidence are not affected.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link to="/" className={buttonVariants({ size: 'lg' })}>Back to the home page</Link>
          <Link to="/properties" className={buttonVariants({ variant: 'outline', size: 'lg' })}>My Properties</Link>
          <Link to="/verify" className={buttonVariants({ variant: 'ghost', size: 'lg' })}>Verify a bundle</Link>
        </div>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/properties" element={<Properties />} />
        <Route path="/share/:token" element={<Share />} />
        <Route path="/start/:mode" element={<Start />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/property/:id" element={<PropertyLayout />}>
          <Route index element={<FirstStep />} />
          <Route path="baseline" element={<Baseline />} />
          <Route path="move-out" element={<MoveOut />} />
          <Route path="evidence" element={<Evidence />} />
          <Route path="audit" element={<Audit />} />
          <Route path="report" element={<Report />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}
