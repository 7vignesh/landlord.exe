import { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react'
import { ProvenanceBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useWorkspace } from '@/hooks/useWorkspace'
import type { LiveCaptureResult } from '@/lib/capture'
import { formatUtc, shortHash } from '@/lib/format'
import { parseTags, saveLiveCapture } from '@/lib/saveCapture'

/** Tier 1: capture or pick a photo, hash it in the browser, request an RFC 3161 timestamp, save. */
export function LiveCaptureDialog({ open, onOpenChange, roomId, roomName }: { open: boolean; onOpenChange: (o: boolean) => void; roomId: string; roomName: string }) {
  const { mutate } = useWorkspace()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [fixture, setFixture] = useState('')
  const [tags, setTags] = useState('')
  const [working, setWorking] = useState(false)
  const [result, setResult] = useState<LiveCaptureResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!file) return setPreview('')
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function reset() {
    setFile(null)
    setFixture('')
    setTags('')
    setResult(null)
    setError(null)
    if (input.current) input.current.value = ''
  }

  async function save() {
    if (!file) return
    setWorking(true)
    setError(null)
    const out = await mutate((repo) =>
      saveLiveCapture({ repo, file, roomId, phase: 'move_in', note: fixture.trim(), tags: parseTags(tags) }),
    )
    setWorking(false)
    if (out.ok) setResult(out.value)
    else setError('The photo could not be saved. See the message at the top of the page.')
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o) }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Live capture: {roomName}</DialogTitle>
          <DialogDescription>Tier 1. The photo is hashed (SHA-256) here in your browser, then an independent time authority stamps the hash. Only the hash is sent to it, never the photo.</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="grid gap-3" data-testid="capture-result">
            <Alert>
              <CheckCircle2 aria-hidden />
              <AlertTitle>Saved</AlertTitle>
              <AlertDescription>
                <span className="font-mono text-xs" data-testid="capture-hash">SHA-256 {shortHash(result.sha256, 20)}</span>
              </AlertDescription>
            </Alert>
            <ProvenanceBadge item={{ provenance: result.provenance, timestamp: result.receipt ? { ...result.receipt, simulated: false } : undefined }} />
            {result.receipt ? (
              <p className="text-sm text-slate-700">Timestamped by {result.receipt.tsaName} at {formatUtc(result.receipt.genTimeUtc)}. The token covers this exact file.</p>
            ) : (
              <Alert>
                <TriangleAlert aria-hidden />
                <AlertTitle>Saved with the hash-chain fallback</AlertTitle>
                <AlertDescription>
                  No time authority could be reached ({result.fallbackReason}). The photo is linked into your hash chain, which proves order but not an outside time. It is labelled that way everywhere.
                </AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={reset}>Add another</Button>
              <Button type="button" onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            <div>
              <input
                ref={input}
                id="live-file"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic"
                capture="environment"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              {preview ? (
                <img src={preview} alt="Selected photo preview" className="aspect-[4/3] w-full rounded-lg border border-slate-200 object-cover" />
              ) : (
                <button
                  type="button"
                  onClick={() => input.current?.click()}
                  className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 text-sm text-slate-700 hover:border-emerald-400"
                >
                  <Camera className="size-6" aria-hidden /> Take or choose a photo
                </button>
              )}
              {preview && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => input.current?.click()}>Choose a different photo</Button>}
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="live-fixture">What is shown (fixture)</Label>
              <Input id="live-fixture" value={fixture} onChange={(e) => setFixture(e.target.value)} placeholder="Wall above the sofa" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="live-tags">Damage already present (optional, comma separated)</Label>
              <Input id="live-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="wall-scuff, nail-holes" />
              <p className="text-xs text-slate-600">These tags are how the audit recognises a landlord charge for damage that was already there.</p>
            </div>
            {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="button" disabled={!file || working} onClick={() => void save()}>
                {working ? <Loader2 className="animate-spin" aria-hidden /> : <ShieldCheck aria-hidden />} {working ? 'Hashing and timestamping…' : 'Hash, timestamp and save'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
