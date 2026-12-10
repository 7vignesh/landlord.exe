import { useEffect, useRef, useState } from 'react'
import { History, ImagePlus, Loader2, TriangleAlert, X } from 'lucide-react'
import { ActionError } from '@/components/ActionError'
import { ToneBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useNow } from '@/hooks/useNow'
import { useWorkspace } from '@/hooks/useWorkspace'
import { evaluateRetroFlags, exifToUtcIso, RETRO_FLAG_TEXT } from '@/lib/exif'
import { formatUtc } from '@/lib/format'
import { PROVENANCE_LABELS } from '@/lib/provenance'
import { parseTags, readRetroDraft, saveRetroImport, type RetroDraft } from '@/lib/saveCapture'

type Draft = RetroDraft & { previewUrl: string; tagText: string }

/** Tier 2: "I already moved in". Bulk import that keeps each photo's own EXIF date and says it is self-reported. */
export function RetroImportDialog({ open, onOpenChange, defaultRoomId }: { open: boolean; onOpenChange: (o: boolean) => void; defaultRoomId: string }) {
  const { ws, mutate, clearError } = useWorkspace()
  const nowISO = useNow()
  const input = useRef<HTMLInputElement>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [done, setDone] = useState<number | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  // Bumped on every reset, so an import that finishes after the dialog was closed cannot write its result back.
  const generation = useRef(0)
  // Preview URLs are created when a file is read and revoked when it leaves the list or the dialog unmounts.
  const urls = useRef(new Set<string>())

  useEffect(() => {
    const live = urls.current
    return () => {
      live.forEach((u) => URL.revokeObjectURL(u))
      live.clear()
    }
  }, [])

  function revoke(url: string) {
    URL.revokeObjectURL(url)
    urls.current.delete(url)
  }

  function reset() {
    generation.current++
    drafts.forEach((d) => revoke(d.previewUrl))
    setDrafts([])
    setProblems([])
    setDone(null)
    setImportError(null)
    if (input.current) input.current.value = ''
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    setReading(true)
    const next: Draft[] = []
    const errors: string[] = []
    for (const file of Array.from(files)) {
      try {
        const draft = await readRetroDraft(file, defaultRoomId, crypto.randomUUID())
        const previewUrl = URL.createObjectURL(file)
        urls.current.add(previewUrl)
        next.push({ ...draft, previewUrl, tagText: '' })
      } catch (e) {
        errors.push(`${file.name}: ${e instanceof Error ? e.message : 'could not be read'}`)
      }
    }
    setDrafts((d) => [...d, ...next])
    setProblems(errors)
    setReading(false)
  }

  function patch(id: string, change: Partial<Draft>) {
    setDrafts((list) => list.map((d) => (d.id === id ? { ...d, ...change } : d)))
  }

  function remove(d: Draft) {
    revoke(d.previewUrl)
    setDrafts((l) => l.filter((x) => x.id !== d.id))
  }

  const missingDates = drafts.filter((d) => !d.exif.dateTimeOriginal && !d.manualDate).length

  async function runImport() {
    const gen = generation.current
    setImporting(true)
    setImportError(null)
    const finished = new Set<string>()
    const out = await mutate(async (repo) => {
      let saved = 0
      for (const draft of drafts) {
        if (await saveRetroImport({ repo, draft: { ...draft, tags: parseTags(draft.tagText) }, leaseStartISO: ws.lease.startISO, nowISO })) saved++
        finished.add(draft.id)
      }
      return saved
    })
    if (gen !== generation.current) return // closed meanwhile; the saved photos show in the room grid
    setImporting(false)
    if (out.ok) setDone(out.value)
    else {
      // Photos already handled leave the list, so "Try again" does not import them twice.
      drafts.filter((d) => finished.has(d.id)).forEach((d) => revoke(d.previewUrl))
      setDrafts((list) => list.filter((d) => !finished.has(d.id)))
      // Shown in this dialog, next to the button that failed, rather than behind it on the page.
      setImportError(finished.size > 0 ? `${out.error} (${finished.size} photo${finished.size === 1 ? ' was' : 's were'} processed before the error and removed from this list.)` : out.error)
      clearError()
    }
  }

  /** Every way out resets the dialog (see LiveCaptureDialog: Base UI does not call onOpenChange for our own buttons). */
  function close() {
    reset()
    setImporting(false)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <p className="figure text-[11px] text-amber-900">Self-reported date</p>
          <DialogTitle className="text-lg font-bold tracking-[-0.02em]">Import older photos</DialogTitle>
          <DialogDescription className="text-ink-3">Pick photos from your camera roll or downloads. Each keeps the date from its own EXIF metadata.</DialogDescription>
        </DialogHeader>

        <div className="flex gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 text-sm">
            <p className="font-semibold">These photos are labelled “{PROVENANCE_LABELS.retro_exif}”</p>
            <p className="mt-0.5 text-amber-950/85">The date comes from the photo itself, which anyone can edit, so it is not independently timestamped. WhatsApp and many messaging apps strip EXIF. For those, send the original file or enter the date yourself below.</p>
          </div>
        </div>

        {done !== null ? (
          <div className="grid gap-3" data-testid="import-result">
            <p className="text-sm text-ink">Imported <span className="figure">{done}</span> photo{done === 1 ? '' : 's'} as self-reported evidence.</p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={reset}>Import more</Button>
              <Button type="button" onClick={close}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            <div>
              <input ref={input} id="retro-files" aria-label="Choose older photos to import" tabIndex={-1} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" onChange={(e) => void onFiles(e.target.files)} />
              <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={reading}>
                {reading ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />} Choose photos
              </Button>
            </div>

            {problems.length > 0 && <ul role="alert" className="text-sm text-rose-700">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}

            <ul className="grid grid-cols-1 gap-3" aria-label="Photos to import">
              {drafts.map((d) => {
                const hasExif = Boolean(d.exif.dateTimeOriginal)
                const captured = hasExif ? exifToUtcIso(d.exif.dateTimeOriginal!, d.exif.offset) : d.manualDate ? `${d.manualDate}T12:00:00.000Z` : undefined
                const flags = evaluateRetroFlags({ hasExifDate: hasExif, hasOffset: Boolean(d.exif.offset), capturedAtUtc: captured, leaseStartISO: ws.lease.startISO, nowISO })
                return (
                  <li key={d.id} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-hairline bg-sheet p-3 sm:grid-cols-[104px_minmax(0,1fr)]" data-testid="retro-draft">
                    <img src={d.previewUrl} alt={`Preview of ${d.file.name}`} className="aspect-[4/3] w-full rounded-lg bg-obsidian object-cover sm:w-[104px]" />
                    <div className="grid min-w-0 gap-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="figure min-w-0 truncate text-xs text-ink">{d.file.name}</p>
                        <button type="button" aria-label={`Remove ${d.file.name}`} className="rounded p-1 text-ink-3 transition-colors duration-150 hover:bg-muted hover:text-ink" onClick={() => remove(d)}><X className="size-4" aria-hidden /></button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <ToneBadge tone="amber"><History aria-hidden /> {hasExif ? PROVENANCE_LABELS.retro_exif : PROVENANCE_LABELS.retro_manual}</ToneBadge>
                        {captured && <span className="figure text-xs text-ink-2">{formatUtc(captured)}</span>}
                        {hasExif && <span className="figure text-[11px] text-ink-3">EXIF {d.exif.dateTimeOriginal}{d.exif.offset ? ` ${d.exif.offset}` : ''}</span>}
                      </div>
                      {!hasExif && (
                        <div className="grid gap-1">
                          <Label htmlFor={`date-${d.id}`}>No capture date in this file. When was it taken?</Label>
                          <Input id={`date-${d.id}`} type="date" className="figure" value={d.manualDate} max={nowISO.slice(0, 10)} onChange={(e) => patch(d.id, { manualDate: e.target.value })} />
                        </div>
                      )}
                      {flags.filter((f) => f !== 'no_exif_date').map((f) => <p key={f} className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900">{RETRO_FLAG_TEXT[f]}</p>)}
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
                        <Input id={`tags-${d.id}`} className="figure" value={d.tagText} onChange={(e) => patch(d.id, { tagText: e.target.value })} placeholder="grout-stain" />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>

            <ActionError message={importError} onRetry={drafts.length > 0 ? () => void runImport() : undefined} />

            <DialogFooter>
              {missingDates > 0 && <p className="mr-auto self-center text-xs text-amber-900"><span className="figure">{missingDates}</span> photo{missingDates === 1 ? ' needs' : 's need'} a date.</p>}
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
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
