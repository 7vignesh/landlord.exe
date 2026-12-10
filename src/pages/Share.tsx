import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, Loader2, Lock, RotateCcw, Scale, TriangleAlert } from 'lucide-react'
import { ReportView } from '@/components/ReportView'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { assess } from '@/hooks/useAudit'
import { useGeneratedAt } from '@/hooks/useNow'
import { ApiError, apiPublic } from '@/lib/api'
import { DEMO_SHARE_TOKEN } from '@/lib/demo/seed'
import { formatUtc } from '@/lib/format'
import { APP_AUDIT_CONFIG } from '@/lib/repo/backendRepo'
import { demoRepository } from '@/lib/repo/demoRepo'
import type { WorkspaceView } from '@/lib/repo'
import { SHARE_CAVEAT, SHARE_LABELS, type ShareStatus } from '@/lib/share'
import { snapshotToView, type ShareSnapshot } from '@/lib/shareSnapshot'

/** How long to wait for the packet. A slow cold start is normal; a hung request should not spin forever. */
const LOAD_TIMEOUT_MS = 20_000
const SLOW_HINT_MS = 4_000

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; retry: boolean }
  | { kind: 'ready'; ws: WorkspaceView; status?: ShareStatus; acknowledgedAt?: string; live: boolean; snapshotSha256?: string; acknowledgedSha256?: string }

/**
 * The landlord's read-only view. The demo token renders the in-browser demo; a real token is checked,
 * logged and served by `GET /api/share/:token` on the server.
 */
export default function Share() {
  const { token = '' } = useParams()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [acking, setAcking] = useState(false)
  const [ackError, setAckError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [slow, setSlow] = useState(false)
  const generatedAtUtc = useGeneratedAt()

  useEffect(() => {
    let active = true
    const slowTimer = setTimeout(() => active && setSlow(true), SLOW_HINT_MS)
    const load =
      token === DEMO_SHARE_TOKEN
        ? demoRepository.load().then((ws): State => ({ kind: 'ready', ws, live: false }))
        : apiPublic<ShareSnapshot>(`/api/share/${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) }).then(
            (s): State => ({
              kind: 'ready',
              ws: snapshotToView(s, APP_AUDIT_CONFIG),
              status: s.statusAtOpen,
              acknowledgedAt: s.acknowledged ? s.events.find((e) => e.kind === 'acknowledged')?.atUtc : undefined,
              acknowledgedSha256: s.events.find((e) => e.kind === 'acknowledged')?.snapshotSha256,
              snapshotSha256: s.snapshotSha256,
              live: true,
            }),
          )
    load
      .then(
        (next) => active && setState(next),
        (e: unknown) => {
          if (!active) return
          const notFound = e instanceof ApiError && e.status === 404
          const timedOut = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')
          setState({
            kind: 'error',
            retry: !notFound,
            message: notFound
              ? 'This link is not valid, has expired, or was revoked by the tenant. Ask the tenant for a new link.'
              : timedOut
                ? 'The packet took too long to load. Check your connection and try again.'
                : 'The packet could not be loaded. Try again in a moment.',
          })
        },
      )
      .finally(() => clearTimeout(slowTimer))
    return () => {
      active = false
      clearTimeout(slowTimer)
    }
  }, [token, attempt])

  const result = useMemo(() => (state.kind === 'ready' ? assess(state.ws).result : null), [state])

  function retry() {
    setState({ kind: 'loading' })
    setSlow(false)
    setAttempt((n) => n + 1)
  }

  async function acknowledge() {
    setAcking(true)
    setAckError(null)
    try {
      const snapshotSha256 = state.kind === 'ready' ? state.snapshotSha256 : undefined
      const r = await apiPublic<{ acknowledged: boolean; atUtc: string; snapshotSha256: string | null }>(`/api/share/${encodeURIComponent(token)}/acknowledge`, { method: 'POST', body: { snapshotSha256 } })
      setState((s) => (s.kind === 'ready' ? { ...s, acknowledgedAt: r.atUtc, acknowledgedSha256: r.snapshotSha256 ?? undefined } : s))
    } catch (e) {
      setAckError(e instanceof ApiError && e.status === 409 ? e.message : 'The acknowledgement could not be recorded. Try again.')
    } finally {
      setAcking(false)
    }
  }

  return (
    <div className="min-h-dvh bg-paper pb-10 print:bg-white">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 print:max-w-none print:px-0 print:pt-0">
        <h1 className="sr-only">Shared settlement packet</h1>
        {state.kind === 'error' ? (
          <Alert className="mx-auto max-w-xl" data-testid="share-error">
            <TriangleAlert aria-hidden />
            <AlertTitle>This link cannot be opened</AlertTitle>
            <AlertDescription>
              <p>{state.message}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {state.retry && (
                  <Button type="button" variant="outline" size="sm" onClick={retry}><RotateCcw aria-hidden /> Try again</Button>
                )}
                <Link className={buttonVariants({ variant: 'ghost', size: 'sm' })} to="/">Back to the home page</Link>
              </div>
            </AlertDescription>
          </Alert>
        ) : state.kind === 'loading' || !result ? (
          <div role="status" className="grid justify-items-center gap-1 py-12 text-sm text-ink-3" data-testid="share-loading"><p className="flex items-center gap-2"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Loading the shared packet</p>{slow && <p className="text-xs">Still loading. The first request can take a few seconds.</p>}</div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            <section
              aria-label="Shared packet notice"
              className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-3 rounded-xl border border-hairline border-l-2 border-l-ink bg-sheet p-3.5 text-sm text-ink-2 print:hidden"
              data-testid="share-notice"
            >
              <div className="flex flex-wrap items-center gap-3">
                <Lock className="size-4 shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  Shared by the tenant for review. <strong className="text-ink">Read-only.</strong>{' '}
                  {state.live ? 'Opening this link was logged in UTC.' : 'This is the demo packet, so opening it is not logged.'}
                </span>
                <Link to="/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>About this tool</Link>
              </div>
              {state.live && state.status && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-hairline pt-3">
                  <p className="eyebrow flex items-center gap-1.5"><Scale className="size-3.5" aria-hidden /> Sharing record</p>
                  <ToneBadge tone={state.acknowledgedAt ? 'emerald' : 'amber'} className="text-[12.5px]">
                    <span data-testid="share-status-label">{state.acknowledgedAt ? SHARE_LABELS.acknowledged : state.status.label}</span>
                  </ToneBadge>
                  {(state.acknowledgedAt ?? state.status.atUtc) && (
                    <span className="figure text-xs text-ink-3">{formatUtc((state.acknowledgedAt ?? state.status.atUtc)!)}</span>
                  )}
                  <div className="ml-auto">
                    {state.acknowledgedAt ? (
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800" data-testid="ack-done"><CheckCircle2 className="size-4" aria-hidden /> Acknowledged</span>
                    ) : (
                      <Button type="button" size="sm" disabled={acking} onClick={() => void acknowledge()}>
                        {acking && <Loader2 className="animate-spin" aria-hidden />} Acknowledge viewing this packet
                      </Button>
                    )}
                  </div>
                  {ackError && <p role="alert" className="w-full text-xs text-rose-700">{ackError}</p>}
                  <p className="w-full text-xs text-ink-3">Acknowledging records that this page was viewed. It does not agree to anything in the packet, and your identity is not checked. {SHARE_CAVEAT}</p>
                  {(state.acknowledgedSha256 ?? state.snapshotSha256) && (
                    <p className="figure w-full text-[11px] text-ink-3" data-testid="packet-fingerprint">
                      {state.acknowledgedSha256 ? 'Acknowledged packet' : 'This packet'}: SHA-256 {(state.acknowledgedSha256 ?? state.snapshotSha256)!.slice(0, 16)}…
                    </p>
                  )}
                </div>
              )}
            </section>
            <div className="-mx-4 bg-desk px-3 py-4 sm:mx-0 sm:rounded-2xl sm:px-6 sm:py-8 print:m-0 print:bg-white print:p-0">
              <ReportView ws={state.ws} result={result} generatedAtUtc={generatedAtUtc} />
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
