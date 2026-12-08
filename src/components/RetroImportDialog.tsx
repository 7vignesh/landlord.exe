import { useEffect, useMemo, useRef, useState } from 'react'
import { History, ImagePlus, Loader2, TriangleAlert, X } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useWorkspace } from '@/hooks/useWorkspace'
import { evaluateRetroFlags, exifToUtcIso, RETRO_FLAG_TEXT } from '@/lib/exif'
import { formatUtc } from '@/lib/format'
import { PROVENANCE_LABELS } from '@/lib/provenance'
import { parseTags, readRetroDraft, saveRetroImport, type RetroDraft } from '@/lib/saveCapture'

/** Tier 2: "I already moved in". Bulk import that keeps each photo's own EXIF date and says it is self-reported. */
export function RetroImportDialog({ open, onOpenChange, defaultRoomId }: { open: boolean; onOpenChange: (o: boolean) => void; defaultRoomId: string }) {
  const { ws, mutate } = useWorkspace()
  const input = useRef<HTMLInputElement>(null)
  const [drafts, setDrafts] = useState<RetroDraft[]>([])
  const [tagText, setTagText] = useState<Record<string, string>>({})
  const [problems, setProblems] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [done, setDone] = useState<number | null>(null)

  const previews = useMemo(() => new Map(drafts.map((d) => [d.id, URL.createObjectURL(d.file)])), [drafts])
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews])

  function reset() {
    setDrafts([])
    setTagText({})
    setProblems([])
    setDone(null)
    if (input.current) input.current.value = ''
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    setReading(true)
    const next: RetroDraft[] = []
    const errors: string[] = []
    for (const file of Array.from(files)) {
      try {
        next.push(await readRetroDraft(file, defaultRoomId, crypto.randomUUID()))
      } catch (e) {
        errors.push(`${file.name}: ${e instanceof Error ? e.message : 'could not be read'}`)
      }
    }
    setDrafts((d) => [...d, ...next])
    setProblems(errors)
    setReading(false)
  }

  function patch(id: string, change: Partial<RetroDraft>) {
    setDrafts((list) => list.map((d) => (d.id === id ? { ...d, ...change } : d)))
  }

  const nowISO = new Date().toISOString()
  const missingDates = drafts.filter((d) => !d.exif.dateTimeOriginal && !d.manualDate).length

  async function runImport() {
    setImporting(true)
    const out = await mutate(async (repo) => {
      let saved = 0
      for (const draft of drafts) {
        const withTags = { ...draft, tags: parseTags(tagText[draft.id] ?? '') }
        if (await saveRetroImport({ repo, draft: withTags, leaseStartISO: ws.lease.startISO, nowISO })) saved++
      }
      return saved
    })
    setImporting(false)
    if (out.ok) setDone(out.value)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o) }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>I already moved in: import photos</DialogTitle>
          <DialogDescription>Tier 2. Pick photos from your camera roll or downloads. Each keeps the date from its own EXIF metadata.</DialogDescription>
        </DialogHeader>

        <Alert className="border-amber-300 bg-amber-50 text-amber-950">
          <TriangleAlert aria-hidden />
          <AlertTitle>These photos are labelled “{PROVENANCE_LABELS.retro_exif}”</AlertTitle>
          <AlertDescription className="text-amber-950/90">
            The date comes from the photo itself, which anyone can edit, so it is not independently timestamped. WhatsApp and many messaging apps strip EXIF. For those, send the original file or enter the date yourself below.
          </AlertDescription>
        </Alert>

        {done !== null ? (
          <div className="grid gap-3" data-testid="import-result">
            <p className="text-sm text-slate-800">Imported {done} photo{done === 1 ? '' : 's'} as Tier 2 evidence.</p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={reset}>Import more</Button>
              <Button type="button" onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            <div>
              <input ref={input} id="retro-files" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" onChange={(e) => void onFiles(e.target.files)} />
              <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={reading}>
                {reading ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />} Choose photos
              </Button>
            </div>

            {problems.length > 0 && (
              <ul role="alert" className="text-sm text-rose-700">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
            )}

            <ul className="grid gap-3" aria-label="Photos to import">
              {drafts.map((d) => {
                const hasExif = Boolean(d.exif.dateTimeOriginal)
                const captured = hasExif ? exifToUtcIso(d.exif.dateTimeOriginal!, d.exif.offset) : d.manualDate ? `${d.manualDate}T12:00:00.000Z` : undefined
                const flags = evaluateRetroFlags({ hasExifDate: hasExif, hasOffset: Boolean(d.exif.offset), capturedAtUtc: captured, leaseStartISO: ws.lease.startISO, nowISO })
                return (
                  <li key={d.id} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[96px_1fr]" data-testid="retro-draft">
                    <img src={previews.get(d.id)} alt={`Preview of ${d.file.name}`} className="aspect-[4/3] w-full rounded-md object-cover sm:w-24" />
                    <div className="grid gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 truncate text-sm font-medium text-slate-900">{d.file.name}</p>
                        <button type="button" aria-label={`Remove ${d.file.name}`} className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setDrafts((l) => l.filter((x) => x.id !== d.id))}><X className="size-4" aria-hidden /></button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <ToneBadge tone="amber"><History aria-hidden /> {hasExif ? PROVENANCE_LABELS.retro_exif : PROVENANCE_LABELS.retro_manual}</ToneBadge>
                        {captured && <span className="text-xs text-slate-700">{formatUtc(captured)}</span>}
                      </div>
                      {!hasExif && (
                        <div className="grid gap-1">
                          <Label htmlFor={`date-${d.id}`}>No capture date in this file. When was it taken?</Label>
                          <Input id={`date-${d.id}`} type="date" value={d.manualDate} max={nowISO.slice(0, 10)} onChange={(e) => patch(d.id, { manualDate: e.target.value })} />
                        </div>
                      )}
                      {flags.filter((f) => f !== 'no_exif_date').map((f) => <p key={f} className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{RETRO_FLAG_TEXT[f]}</p>)}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="grid gap-1">
                          <Label htmlFor={`room-${d.id}`}>Room</Label>
                          <NativeSelect id={`room-${d.id}`} value={d.roomId} onChange={(e) => patch(d.id, { roomId: e.target.value })}>
                            {ws.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </NativeSelect>
                        </div>
                        <div className="grid gap-1">
                          <Label htmlFor={`note-${d.id}`}>What is shown</Label>
                          <Input id={`note-${d.id}`} value={d.note} onChange={(e) => patch(d.id, { note: e.target.value })} placeholder="Kitchen sink" />
                        </div>
                      </div>
                      <div className="grid gap-1">
                        <Label htmlFor={`tags-${d.id}`}>Damage already present (optional)</Label>
                        <Input id={`tags-${d.id}`} value={tagText[d.id] ?? ''} onChange={(e) => setTagText((t) => ({ ...t, [d.id]: e.target.value }))} placeholder="grout-stain" />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>

            <DialogFooter>
              {missingDates > 0 && <p className="mr-auto self-center text-xs text-amber-900">{missingDates} photo{missingDates === 1 ? ' needs' : 's need'} a date.</p>}
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="button" disabled={drafts.length === 0 || missingDates > 0 || importing} onClick={() => void runImport()}>
                {importing && <Loader2 className="animate-spin" aria-hidden />} Import {drafts.length || ''} photo{drafts.length === 1 ? '' : 's'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
