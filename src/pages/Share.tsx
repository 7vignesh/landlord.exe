import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Loader2, Lock, TriangleAlert } from 'lucide-react'
import { ReportView } from '@/components/ReportView'
import { SiteHeader } from '@/components/SiteHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { DEMO_SHARE_TOKEN } from '@/lib/demo/seed'
import { runAudit, type AuditResult } from '@/lib/audit'
import { baselineOf } from '@/hooks/useAudit'
import { demoRepository } from '@/lib/repo/demoRepo'
import type { WorkspaceView } from '@/lib/repo'

/**
 * The landlord's read-only view. Only the demo link works in this local build: opening a real link
 * has to be checked and logged by a server route (task T11), which does not exist yet.
 */
export default function Share() {
  const { token = '' } = useParams()
  const isDemo = token === DEMO_SHARE_TOKEN
  const [ws, setWs] = useState<WorkspaceView | null>(null)
  const generatedAtUtc = useMemo(() => new Date().toISOString(), [])

  useEffect(() => {
    if (isDemo) void demoRepository.load().then(setWs)
  }, [isDemo])

  const result: AuditResult | null = useMemo(
    () => (ws ? runAudit({ lease: ws.lease, baseline: baselineOf(ws), claims: ws.claims, config: ws.config }) : null),
    [ws],
  )

  return (
    <div className="min-h-dvh bg-slate-50 pb-10 print:bg-white">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-4 pt-4 print:max-w-none print:px-0 print:pt-0">
        {!isDemo ? (
          <Alert className="mx-auto max-w-xl">
            <TriangleAlert aria-hidden />
            <AlertTitle>This link cannot be opened in the local build</AlertTitle>
            <AlertDescription>
              Landlord links are checked and logged by a server route that is not built yet. <Link className="underline" to="/">Back to the home page</Link>
            </AlertDescription>
          </Alert>
        ) : !ws || !result ? (
          <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading shared packet…</p>
        ) : (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-700 print:hidden">
              <Lock className="size-4 text-slate-500" aria-hidden />
              <span className="min-w-0 flex-1">Shared by the tenant for review. Read-only. This is the demo packet, so opening it is not logged.</span>
              <Link to="/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>About this tool</Link>
            </div>
            <ReportView ws={ws} result={result} generatedAtUtc={generatedAtUtc} />
          </div>
        )}
      </main>
    </div>
  )
}
