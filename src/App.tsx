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
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-ink">Page not found</h1>
        <p className="mt-2 text-sm text-ink-3">That address does not exist.</p>
        <Link to="/" className={buttonVariants({ className: 'mt-4' })}>Back to the home page</Link>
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
