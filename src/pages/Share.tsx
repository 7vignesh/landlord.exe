import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Loader2, Lock, TriangleAlert } from 'lucide-react'
import { ReportView } from '@/components/ReportView'
import { SiteHeader } from '@/components/SiteHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { baselineOf } from '@/hooks/useAudit'
import { useGeneratedAt } from '@/hooks/useNow'
import { runAudit, type AuditResult } from '@/lib/audit'
import { DEMO_SHARE_TOKEN } from '@/lib/demo/seed'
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
  const generatedAtUtc = useGeneratedAt()

  useEffect(() => {
    if (!isDemo) return
    let active = true
    void demoRepository.load().then((view) => {
      if (active) setWs(view)
    })
    return () => {
      active = false
    }
  }, [isDemo])

  const result: AuditResult | null = useMemo(
    () => (ws ? runAudit({ lease: ws.lease, baseline: baselineOf(ws), claims: ws.claims, config: ws.config }) : null),
    [ws],
  )

  return (
    <div className="min-h-dvh bg-paper pb-10 print:bg-sheet">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 print:max-w-none print:px-0 print:pt-0">
        <h1 className="sr-only">Shared settlement packet</h1>
        {!isDemo ? (
          <Alert className="mx-auto max-w-xl">
            <TriangleAlert aria-hidden />
            <AlertTitle>This link cannot be opened in the local build</AlertTitle>
            <AlertDescription>
              Landlord links are checked and logged by a server route that is not built yet. <Link className="underline" to="/">Back to the home page</Link>
            </AlertDescription>
          </Alert>
        ) : !ws || !result ? (
          <p className="flex items-center justify-center gap-2 py-12 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading shared packet…</p>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-3 rounded-xl border border-hairline border-l-2 border-l-ink bg-sheet p-3.5 text-sm text-ink-2 print:hidden">
              <Lock className="size-4 shrink-0 text-ink-3" aria-hidden />
              <span className="min-w-0 flex-1">Shared by the tenant for review. Read-only. This is the demo packet, so opening it is not logged.</span>
              <Link to="/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>About this tool</Link>
            </div>
            <div className="-mx-4 bg-zinc-100 px-3 py-4 sm:mx-0 sm:rounded-2xl sm:px-6 sm:py-8 print:m-0 print:bg-sheet print:p-0">
              <ReportView ws={ws} result={result} generatedAtUtc={generatedAtUtc} />
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
