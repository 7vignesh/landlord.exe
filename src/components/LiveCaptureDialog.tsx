import { useRef, useState } from 'react'
import { Camera, CheckCircle2, ChevronDown, ImagePlus, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react'
import { ActionError } from '@/components/ActionError'
import { ProvenanceBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useObjectUrl } from '@/hooks/useObjectUrl'
import { useTimestampingAvailable } from '@/hooks/useTimestamping'
import { useWorkspace } from '@/hooks/useWorkspace'
import type { LiveCaptureResult } from '@/lib/capture'
import { formatUtc } from '@/lib/format'
import { parseTags, saveLiveCapture } from '@/lib/saveCapture'

/** What actually happens to a new photo, said plainly. Never promises a timestamp that will not be requested. */
function captureExplanation(timestamping: boolean | undefined): string {
  if (timestamping) return 'The photo is fingerprinted (SHA-256) on this device, then an independent time authority timestamps that fingerprint. Only the fingerprint is sent, never the photo.'
  if (timestamping === false)
    return "The photo is fingerprinted (SHA-256) on this device and added to this rental's tamper-evident chain, which records the order of your photos. Independent timestamping is not set up, so this does not prove an outside time."
  return 'The photo is fingerprinted (SHA-256) on this device before it is saved.'
}

/**
 * Take a new photo (provenance live_tsa or live_chain): camera or file, fingerprint in the browser, timestamp only
 * when a time authority is configured, save. Errors are shown in this dialog with a retry.
 */
export function LiveCaptureDialog({ open, onOpenChange, roomId, roomName }: { open: boolean; onOpenChange: (o: boolean) => void; roomId: string; roomName: string }) {
  const { ws, mutate, clearError } = useWorkspace()
  const timestamping = useTimestampingAvailable(ws.isDemo)
  const camera = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFileState] = useState<File | null>(null)
  const [preview, setPreviewBlob] = useObjectUrl()
  const [fixture, setFixture] = useState('')
  const [tags, setTags] = useState('')
  const [working, setWorking] = useState(false)
  const [result, setResult] = useState<LiveCaptureResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Bumped on every reset, so a save that finishes after the dialog was closed or restarted cannot write its result back.
  const generation = useRef(0)

  function setFile(next: File | null) {
    setFileState(next)
    setPreviewBlob(next)
    setError(null)
  }

  function reset() {
    generation.current++
    setFile(null)
    setFixture('')
    setTags('')
    setResult(null)
    setError(null)
    for (const el of [camera.current, picker.current]) if (el) el.value = ''
  }

  async function save() {
    if (!file) return
    const gen = generation.current
    setWorking(true)
    setError(null)
    const out = await mutate((repo) => saveLiveCapture({ repo, file, roomId, phase: 'move_in', note: fixture.trim(), tags: parseTags(tags) }))
    if (gen !== generation.current) return // closed or restarted meanwhile; the photo is saved and shows in the room grid
    setWorking(false)
    if (out.ok) setResult(out.value)
    else {
      setError(out.error)
      clearError()
    }
  }

  /**
   * Every way out of the dialog resets it. Base UI calls onOpenChange only for its own dismissals (close button, Esc,
   * outside click), so buttons that close it must reset too, or reopening shows the previous photo's result.
   */
  function close() {
    reset()
    setWorking(false)
    onOpenChange(false)
  }

  const chainOnly = result && !result.receipt
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <p className="figure text-[11px] text-ink-3">New photo · {roomName}</p>
          <DialogTitle className="text-lg font-bold tracking-[-0.02em]">Take a new photo: {roomName}</DialogTitle>
          <DialogDescription className="text-ink-3">{captureExplanation(timestamping)}</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="enter grid gap-3" data-testid="capture-result">
            <div className="rounded-xl border border-hairline bg-paper p-3.5">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-ink" role="status"><CheckCircle2 className="size-4 text-emerald-700" aria-hidden /> Saved</p>
              <p className="mt-1 text-xs text-ink-3">Recorded {formatUtc(result.capturedAtUtc)}</p>
              <div className="mt-2.5">
                <ProvenanceBadge item={{ provenance: result.provenance, timestamp: result.receipt && result.provenance === 'live_tsa' ? { ...result.receipt, simulated: false, validation: 'server_validated' } : undefined }} />
              </div>
              <details className="group mt-3 text-xs">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="size-3.5 transition-transform duration-150 group-open:rotate-180" aria-hidden /> Technical details
                </summary>
                <dl className="mt-1 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1">
                  <dt className="text-ink-3">SHA-256</dt>
                  <dd className="figure break-all text-ink" data-testid="capture-hash">{result.sha256}</dd>
                  {result.receipt && (
                    <>
                      <dt className="text-ink-3">Timestamp</dt>
                      <dd className="figure text-ink-2">{result.receipt.tsaName} · {formatUtc(result.receipt.genTimeUtc)}</dd>
                    </>
                  )}
                </dl>
              </details>
            </div>
            {chainOnly &&
              (timestamping ? (
                <Alert>
                  <TriangleAlert aria-hidden />
                  <AlertTitle>Saved without a timestamp</AlertTitle>
                  <AlertDescription>The time authority could not be reached ({result.fallbackReason}). The photo is in your tamper-evident chain, which records order but not an outside time, and it is labelled that way everywhere.</AlertDescription>
                </Alert>
              ) : (
                <p className="text-xs text-ink-3">Added to this rental&apos;s tamper-evident chain. It shows the order of your photos, not an outside time.</p>
              ))}
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={reset}>Add another</Button>
              <Button type="button" className="h-11 sm:h-9" onClick={close}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            {/* #live-file opens the camera on phones; #live-pick opens the file picker. Original bytes are kept as-is. */}
            <input ref={camera} id="live-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <input ref={picker} id="live-pick" type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <div className="rounded-[18px] bg-obsidian p-1.5">
              {preview ? (
                <img src={preview} alt="Selected photo preview" className="aspect-[4/3] w-full rounded-xl object-cover" />
              ) : (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/25 px-6 text-center text-sm text-snow/80">
                  <Camera className="size-7 text-lime" aria-hidden />
                  <p className="mt-1 font-semibold text-snow">Stand where you can see the whole fixture</p>
                  <p className="text-xs">JPEG, PNG, WebP or HEIC, up to 15 MB. Kept exactly as taken.</p>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" size="lg" className="h-12" onClick={() => camera.current?.click()}><Camera aria-hidden /> {preview ? 'Retake' : 'Take photo'}</Button>
              <Button type="button" size="lg" variant="outline" className="h-12" onClick={() => picker.current?.click()}><ImagePlus aria-hidden /> Choose file</Button>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="live-fixture">What is shown (fixture)</Label>
              <Input id="live-fixture" value={fixture} onChange={(e) => setFixture(e.target.value)} aria-describedby="live-fixture-hint" />
              <p id="live-fixture-hint" className="text-xs text-ink-3">e.g. Wall above the sofa</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="live-tags">Damage already present (optional, comma separated)</Label>
              <Input id="live-tags" value={tags} onChange={(e) => setTags(e.target.value)} className="figure" aria-describedby="live-tags-hint" />
              <p id="live-tags-hint" className="text-xs text-ink-3">e.g. wall-scuff, nail-holes. If the landlord later charges for one of these, the check sees it was already there.</p>
            </div>
            <ActionError message={error} onRetry={file ? () => void save() : undefined} />
            {working && <p role="status" className="text-xs text-ink-3">{timestamping ? 'Fingerprinting and timestamping…' : 'Fingerprinting and saving…'}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={close}>Cancel</Button>
              <Button type="button" className="h-11 sm:h-9" disabled={!file || working} aria-busy={working || undefined} onClick={() => void save()}>
                {working ? <Loader2 className="animate-spin" aria-hidden /> : <ShieldCheck aria-hidden />} Save photo
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
