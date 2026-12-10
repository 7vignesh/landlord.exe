import { APP_NAME } from '@/lib/brand'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, FileArchive, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { Button, buttonVariants } from '@/components/ui/button'
import { useWorkspace } from '@/hooks/useWorkspace'
import { ExportError, exportBundle, type ExportedBundle } from '@/lib/bundle/buildBundle'
import { packetItems } from '@/lib/bundle/fromWorkspace'
import { formatMoney } from '@/lib/format'

/** Download the evidence bundle: originals, manifest, timestamps, calculation and report, checkable by anyone. */
export function ExportPanel() {
  const { ws, repo } = useWorkspace()
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'working'; text: string } | { kind: 'done'; out: ExportedBundle } | { kind: 'error'; message: string }>({ kind: 'idle' })
  const included = packetItems(ws)
  const docs = ws.evidence.filter((e) => (e.kind ?? 'photo') !== 'photo')
  const privateDocs = docs.filter((d) => !d.inPacket).length

  async function run() {
    setState({ kind: 'working', text: 'Preparing…' })
    try {
      const out = await exportBundle({ ws, repo, money: formatMoney, onProgress: (text) => setState({ kind: 'working', text }) })
      const url = URL.createObjectURL(out.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = out.fileName
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setState({ kind: 'done', out })
    } catch (e) {
      setState({ kind: 'error', message: e instanceof ExportError ? e.message : 'The bundle could not be built. Try again.' })
    }
  }

  return (
    <section aria-labelledby="export-heading" className="surface p-4 sm:p-5" data-testid="export-panel">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <p className="eyebrow flex items-center gap-1.5"><FileArchive className="size-3.5" aria-hidden /> Evidence bundle</p>
          <h2 id="export-heading" className="mt-0.5 text-base font-semibold">Download a bundle anyone can check</h2>
          <p className="mt-1 text-sm text-ink-2">
            One ZIP with the original files, their fingerprints, timestamps, this calculation and the report. Your landlord, a mediator or anyone else can check it on the Verify page or with OpenSSL, without an account and without trusting {ws.isDemo ? 'this demo' : APP_NAME}.
          </p>
          <p className="mt-2 text-xs text-ink-3">
            {included.length} items included{privateDocs > 0 ? `; ${privateDocs} private document${privateDocs === 1 ? '' : 's'} left out (include them on the evidence page)` : ''}. Photos keep their original metadata, such as location and camera details, because changing a file would change its fingerprint.
          </p>
        </div>
        <Button type="button" onClick={() => void run()} disabled={state.kind === 'working'} data-testid="export-bundle">
          {state.kind === 'working' ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} {ws.isDemo ? 'Download sample bundle' : 'Download bundle'}
        </Button>
      </div>
      <div aria-live="polite" className="mt-3 text-sm">
        {state.kind === 'working' && <p className="text-ink-3">{state.text}</p>}
        {state.kind === 'error' && <p role="alert" className="flex gap-2 text-rose-700"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {state.message}</p>}
        {state.kind === 'done' && (
          <div className="grid gap-2" data-testid="export-result">
            <p className="flex flex-wrap items-center gap-2">
              <span className="figure text-xs text-ink-2">{state.out.fileName}</span>
              {state.out.anchored ? (
                <ToneBadge tone={state.out.sample ? 'slate' : 'emerald'}><ShieldCheck aria-hidden /> {state.out.sample ? 'Anchored by the demonstration authority' : 'Manifest timestamped'}</ToneBadge>
              ) : (
                <ToneBadge tone="amber"><TriangleAlert aria-hidden /> Not anchored: no time authority answered</ToneBadge>
              )}
            </p>
            {state.out.sample && <p className="text-xs text-ink-3">The demo downloads a sample built from the original Unit 4B data, so your edits in this tab are not in it.</p>}
            {!state.out.anchored && <p className="text-xs text-ink-3">The files and figures are complete, but nothing proves when the bundle was made. Try again later before relying on it.</p>}
            {state.out.differsFromWorkspace && <p className="text-xs text-amber-900">Leaving private items out changes the figures in this bundle compared with this screen.</p>}
            <Link to="/verify" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'w-fit' })}>Check it on the Verify page</Link>
          </div>
        )}
      </div>
    </section>
  )
}
